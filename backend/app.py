
from pathlib import Path
from dotenv import load_dotenv, find_dotenv
import numpy as np
import pandas as pd
from flask import Flask, jsonify, request
from flask_cors import CORS
from sklearn.linear_model import LinearRegression, Ridge
from sklearn.ensemble import RandomForestRegressor, GradientBoostingRegressor
from statsmodels.tsa.statespace.sarimax import SARIMAX
import os
from flask_mail import Mail, Message
import mysql.connector
import hmac
from decimal import Decimal
import json
import time
from datetime import datetime
from urllib.request import urlopen

# --- Taux de change EUR -> TND mis à jour automatiquement -----------------
# Le taux est lu sur un service public, gardé en mémoire une heure, puis
# remplacé par le taux de repli (3,4) si le service est injoignable.
DEFAULT_EUR_TND_RATE = 3.4
DEFAULT_TND_RATES = {"EUR": DEFAULT_EUR_TND_RATE}
EUR_TND_CACHE_SECONDS = 3600
_tnd_rate_cache = {}


def get_tnd_rate(currency):
    """Retourne (taux, source, date de mise à jour) pour 1 unité de la
    devise donnée en TND. Taux (None, 'indisponible', None) si inconnu."""
    currency = (currency or "").upper()
    if currency == "TND":
        return 1.0, "live", None
    now = time.time()
    cached = _tnd_rate_cache.get(currency)
    if cached and now - cached["fetched_at"] < EUR_TND_CACHE_SECONDS:
        return cached["rate"], "live", cached["updated"]
    try:
        url = f"https://open.er-api.com/v6/latest/{currency}"
        with urlopen(url, timeout=4) as r:
            payload = json.loads(r.read().decode("utf-8"))
        rate = float(payload["rates"]["TND"])
        if rate <= 0:
            raise ValueError("taux invalide")
        updated = datetime.now().strftime("%d/%m/%Y %H:%M")
        _tnd_rate_cache[currency] = {
            "rate": rate, "fetched_at": now, "updated": updated
        }
        return rate, "live", updated
    except Exception:
        print(f"Taux {currency}/TND indisponible, repli utilisé.")
        if cached:
            return cached["rate"], "live", cached["updated"]
        default = DEFAULT_TND_RATES.get(currency)
        if default:
            return default, "repli", None
        return None, "indisponible", None


def get_eur_tnd_rate():
    """Taux EUR -> TND (compatibilité avec le catalogue)."""
    return get_tnd_rate("EUR")


app = Flask(__name__)
load_dotenv(Path(__file__).resolve().parent / ".env", override=False)
print("Flask internal secret loaded:", bool(os.getenv("FLASK_INTERNAL_SECRET")))
app.config["MAIL_SERVER"] = "smtp.gmail.com"
app.config["MAIL_PORT"] = 587
app.config["MAIL_USE_TLS"] = True
app.config["MAIL_USERNAME"] = os.getenv("MAIL_USERNAME")
app.config["MAIL_PASSWORD"] = os.getenv("MAIL_PASSWORD")
app.config["MAIL_DEFAULT_SENDER"] = os.getenv("MAIL_DEFAULT_SENDER")

mail = Mail(app)
def get_db_connection():
    return mysql.connector.connect(
        host=os.getenv("DB_HOST", "localhost"),
        user=os.getenv("DB_USER", "root"),
        password=os.getenv("DB_PASSWORD", ""),
        database=os.getenv("DB_NAME", "dw_pfe")
    )
if not app.config["MAIL_USERNAME"] or not app.config["MAIL_PASSWORD"]:
    print("WARNING: Email credentials were not loaded from .env")
else:
    print("Email configuration loaded.")
CORS(app)

DATA_DIR = Path(__file__).parent / "data"
SALES_FILE = DATA_DIR / "Ventes_clean.xlsx"
PRODUCTS_FILE = DATA_DIR / "Produits_Clean.xlsx"


def load_sales():
    if not SALES_FILE.exists():
        raise FileNotFoundError(f"Fichier ventes introuvable : {SALES_FILE}")
    if not PRODUCTS_FILE.exists():
        raise FileNotFoundError(f"Fichier produits introuvable : {PRODUCTS_FILE}")

    sales = pd.read_excel(SALES_FILE)
    products = pd.read_excel(PRODUCTS_FILE)

    sales["date_vente"] = pd.to_datetime(
        sales["date_vente"], errors="coerce"
    )
    sales["quantité"] = pd.to_numeric(
        sales["quantité"], errors="coerce"
    )
    sales["remise"] = pd.to_numeric(
        sales["remise"], errors="coerce"
    ).fillna(0)
    products["prix_tnd"] = pd.to_numeric(
        products["prix_tnd"], errors="coerce"
    )

    if sales["remise"].max() > 1:
        sales["remise"] /= 100

    sales["remise"] = sales["remise"].clip(0, 1)

    data = sales.merge(
        products[["produit_id", "prix_tnd"]],
        on="produit_id",
        how="left",
        validate="many_to_one"
    )

    data = data.dropna(
        subset=["date_vente", "quantité", "prix_tnd"]
    )

    data["ca_estime"] = (
        data["quantité"]
        * data["prix_tnd"]
        * (1 - data["remise"])
    )


    return data

@app.route("/api/stores", methods=["GET"])
def get_stores():
    expected_secret = os.getenv("FLASK_INTERNAL_SECRET", "")
    received_secret = request.headers.get("X-Internal-Secret", "")

    if (
        not expected_secret
        or not received_secret
        or not hmac.compare_digest(expected_secret, received_secret)
    ):
        return jsonify({"error": "Accès non autorisé."}), 401

    user_role = request.headers.get("X-User-Role", "")

    if user_role not in ("admin", "manager", "user", "director"):
        return jsonify({"error": "Rôle non autorisé."}), 403

    try:
        data = load_sales()

        if "nom_magasin" not in data.columns:
            return jsonify({
                "error": "La colonne nom_magasin est absente."
            }), 400

        stores = sorted(
            data["nom_magasin"]
            .dropna()
            .astype(str)
            .str.strip()
            .loc[lambda s: s != ""]
            .unique()
            .tolist()
        )

        return jsonify({"stores": stores}), 200

    except Exception:
        app.logger.exception("Erreur lors du chargement des magasins")
        return jsonify({
            "error": "Impossible de charger les magasins."
        }), 500

def build_series(data, target, frequency):
    column = "quantité" if target == "quantity" else "ca_estime"
    rule = "W-SUN" if frequency == "weekly" else "MS"

    series = (
        data.set_index("date_vente")[column]
        .resample(rule)
        .sum()
        .astype(float)
    )

    series = series.asfreq(rule, fill_value=0)

    if series.empty:
        raise ValueError("Aucune donnée historique exploitable.")

    return series


def make_features(series, frequency):
    frame = pd.DataFrame(index=series.index)
    frame["y"] = series.astype(float)
    frame["temps"] = np.arange(len(series))

    if frequency == "weekly":
        cycle = series.index.isocalendar().week.to_numpy()
        period = 52.18
        lags = [1, 2, 3, 4, 8, 13, 26, 52]
        windows = [4, 8, 13]
    else:
        cycle = series.index.month.to_numpy()
        period = 12
        lags = [1, 2, 3, 6, 12]
        windows = [3, 6, 12]

    frame["cycle_sin"] = np.sin(2 * np.pi * cycle / period)
    frame["cycle_cos"] = np.cos(2 * np.pi * cycle / period)

    for lag in lags:
        frame[f"lag_{lag}"] = series.shift(lag)

    for window in windows:
        frame[f"moyenne_{window}"] = (
            series.shift(1).rolling(window).mean()
        )

    return frame.dropna(), lags, windows


def create_model(name):
    if name == "Régression linéaire":
        return LinearRegression()

    if name == "Ridge":
        return Ridge(alpha=10.0)

    if name == "Random Forest":
        return RandomForestRegressor(
            n_estimators=200,
            max_depth=4,
            min_samples_leaf=3,
            random_state=42,
            n_jobs=-1
        )

    if name == "Gradient Boosting":
        return GradientBoostingRegressor(
            n_estimators=50,
            learning_rate=0.03,
            max_depth=2,
            loss="huber",
            random_state=42
        )

    raise ValueError(f"Modèle inconnu : {name}")


MODEL_NAMES = [
    "Régression linéaire",
    "Ridge",
    "Random Forest",
    "Gradient Boosting",
    "Naïf saisonnier",
]


def next_date_after(date, frequency):
    if frequency == "weekly":
        return date + pd.Timedelta(days=7)

    return date + pd.offsets.MonthBegin(1)


def predict_recursive(series, frequency, horizon, model_name):
    history = series.copy().astype(float)

    if history.empty:
        raise ValueError("Aucune donnée historique exploitable.")

    if frequency not in ("weekly", "monthly"):
        raise ValueError("Fréquence invalide.")

    if horizon < 1:
        raise ValueError("L'horizon doit être positif.")

    # SARIMA: seasonal period 52 for weekly and 12 for monthly.
    if model_name == "SARIMA":
        period = 52 if frequency == "weekly" else 12
        min_observations = 2 * period

        if len(history) < min_observations:
            raise ValueError(
                f"SARIMA nécessite au moins {min_observations} "
                f"observations pour une série {frequency}."
            )

        # Scale large revenue values to thousands, but leave quantities
        # unchanged so small quantity values are not unnecessarily shrunk.
        scale_factor = 1000.0 if history.abs().median() >= 1000 else 1.0
        scaled_history = history / scale_factor

        fitted_model = SARIMAX(
            scaled_history,
            order=(1, 0, 1),
            seasonal_order=(1, 0, 0, period),
            enforce_stationarity=False,
            enforce_invertibility=False
        ).fit(disp=False, maxiter=200)

        forecast_values = (
            fitted_model.forecast(steps=horizon).to_numpy(dtype=float)
            * scale_factor
        )

        results = []
        next_date = history.index[-1]

        for value in forecast_values:
            next_date = next_date_after(next_date, frequency)
            results.append({
                "date": next_date.strftime("%Y-%m-%d"),
                "valeur_prevue": round(max(0.0, float(value)), 2)
            })

        return results

    # Seasonal naive baseline.
    if model_name == "Naïf saisonnier":
        lags = (
            [1, 2, 3, 4, 8, 13, 26, 52]
            if frequency == "weekly"
            else [1, 2, 3, 6, 12]
        )
        windows = []
        features = []
        model = None

    else:
        frame, lags, windows = make_features(history, frequency)

        if len(frame) < 10:
            raise ValueError(
                "Pas assez de données pour entraîner le modèle."
            )

        features = [column for column in frame.columns if column != "y"]
        model = create_model(model_name)
        model.fit(frame[features], frame["y"])

    seasonal_period = 52 if frequency == "weekly" else 12
    results = []

    for _ in range(horizon):
        next_date = next_date_after(history.index[-1], frequency)

        if model_name == "Naïf saisonnier":
            if len(history) >= seasonal_period:
                prediction = float(history.iloc[-seasonal_period])
            else:
                prediction = float(history.iloc[-1])

        else:
            if frequency == "weekly":
                cycle = next_date.isocalendar().week
                cycle_period = 52.18
            else:
                cycle = next_date.month
                cycle_period = 12

            row = {
                "temps": len(history),
                "cycle_sin": np.sin(
                    2 * np.pi * cycle / cycle_period
                ),
                "cycle_cos": np.cos(
                    2 * np.pi * cycle / cycle_period
                ),
            }

            for lag in lags:
                row[f"lag_{lag}"] = float(history.iloc[-lag])

            for window in windows:
                row[f"moyenne_{window}"] = float(
                    history.iloc[-window:].mean()
                )

            prediction = float(
                model.predict(pd.DataFrame([row])[features])[0]
            )

        prediction = max(0.0, prediction)

        results.append({
            "date": next_date.strftime("%Y-%m-%d"),
            "valeur_prevue": round(prediction, 2)
        })

        history.loc[next_date] = prediction

    return results


def _validation_cutoffs(series, frequency, horizon):
    """Return common rolling-origin cutoffs for all candidate models."""
    _, lags, _ = make_features(series, frequency)
    max_lag = max(lags)

    seasonal_period = 52 if frequency == "weekly" else 12

    # Cutoffs are zero-based, so 2 * period - 1 gives 2 full cycles.
    min_cutoff = max(max_lag + 9, 2 * seasonal_period - 1)
    last_cutoff = len(series) - horizon - 1

    if last_cutoff < min_cutoff:
        raise ValueError(
            "Historique insuffisant pour valider cet horizon. "
            "Ajoutez des observations réelles ou réduisez l'horizon."
        )

    return list(range(min_cutoff, last_cutoff + 1))


def select_best_model(series, frequency, horizon, force_model=None):
    eligible = _validation_cutoffs(series, frequency, horizon)

    # Evaluate up to 15 evenly spaced historical forecast origins.
    positions = np.linspace(
        0,
        len(eligible) - 1,
        num=min(15, len(eligible)),
        dtype=int
    )
    cutoffs = sorted(set(eligible[position] for position in positions))

    # Compare every candidate on the same series and forecast origins.
    candidate_models = MODEL_NAMES + ["SARIMA"]
    scores = {}

    for model_name in candidate_models:
        actual_values = []
        predicted_values = []
        successful_origins = 0

        for cutoff in cutoffs:
            train_series = series.iloc[:cutoff + 1]
            actual = series.iloc[cutoff + 1:cutoff + horizon + 1]

            if len(actual) != horizon:
                continue

            try:
                predictions = predict_recursive(
                    train_series, frequency, horizon, model_name
                )
            except Exception as exc:
                app.logger.warning(
                    "Échec validation modèle %s au cutoff %s : %s",
                    model_name,
                    cutoff,
                    exc
                )
                continue

            if len(predictions) != horizon:
                continue

            predicted = np.array(
                [item["valeur_prevue"] for item in predictions],
                dtype=float
            )

            actual_values.extend(actual.to_numpy(dtype=float))
            predicted_values.extend(predicted)
            successful_origins += 1

        if actual_values and successful_origins:
            errors = (
                np.asarray(predicted_values, dtype=float)
                - np.asarray(actual_values, dtype=float)
            )

            scores[model_name] = {
                "mae": float(np.mean(np.abs(errors))),
                "rmse": float(np.sqrt(np.mean(errors ** 2))),
                "origins": successful_origins
            }

    if not scores:
        raise ValueError(
            "Impossible de valider les modèles avec les données disponibles."
        )

    if force_model is not None and force_model in scores:
        best_name = force_model
    else:
        best_name = min(
            scores,
            key=lambda candidate: (
                scores[candidate]["mae"],
                scores[candidate]["rmse"]
            )
        )

    return best_name, scores[best_name]


def evaluate_by_forecast_step(series, frequency, horizon):
    """Evaluate each forecast lead time using rolling historical origins."""
    cutoffs = _validation_cutoffs(series, frequency, horizon)

    candidate_models = MODEL_NAMES + ["SARIMA"]
    records = []

    for model_name in candidate_models:
        errors_by_step = [[] for _ in range(horizon)]

        for cutoff in cutoffs:
            history = series.iloc[:cutoff + 1]
            actual = series.iloc[cutoff + 1:cutoff + horizon + 1]

            if len(actual) != horizon:
                continue

            try:
                predictions = predict_recursive(
                    history, frequency, horizon, model_name
                )
            except Exception as exc:
                app.logger.warning(
                    "Échec validation modèle %s au cutoff %s : %s",
                    model_name,
                    cutoff,
                    exc
                )
                continue

            if len(predictions) != horizon:
                continue

            for step, (observed, prediction) in enumerate(
                zip(actual.to_numpy(dtype=float), predictions)
            ):
                errors_by_step[step].append(
                    float(prediction["valeur_prevue"]) - float(observed)
                )

        for step, errors in enumerate(errors_by_step, start=1):
            if not errors:
                continue

            errors = np.asarray(errors, dtype=float)

            records.append({
                "model": model_name,
                "step": step,
                "mae": round(float(np.mean(np.abs(errors))), 2),
                "rmse": round(float(np.sqrt(np.mean(errors ** 2))), 2),
                "origins": len(errors)
            })

    return records


def forecast_series(series, frequency, horizon, target):
    # Model selection is performed independently on the requested series:
    # quantity uses quantities; revenue uses estimated revenue.
    best_name, validation = select_best_model(
        series,
        frequency,
        horizon
    )

    results = predict_recursive(
        series,
        frequency,
        horizon,
        best_name
    )

    return results, best_name, validation





@app.route("/api/forecast", methods=["POST"])
def create_forecast():
    # Verify the request came through Node.js
    import hmac

    expected_secret = os.getenv("FLASK_INTERNAL_SECRET", "")
    received_secret = request.headers.get("X-Internal-Secret", "")

    if (
        not expected_secret
        or not received_secret
        or not hmac.compare_digest(expected_secret, received_secret)
    ):
        return jsonify({"error": "Accès non autorisé."}), 401

    user_role = request.headers.get("X-User-Role", "")

    if user_role not in ("admin", "manager","director"):
     return jsonify({"error": "Rôle non autorisé."}), 403

    store_id = None

    if user_role == "manager":
        try:
            store_id = int(request.headers.get("X-Store-Id", ""))
            if not 1 <= store_id <= 10:
                raise ValueError()
        except (TypeError, ValueError):
            return jsonify({"error": "Magasin invalide."}), 403

    payload = request.get_json(silent=True) or {}

    target = payload.get("target")
    frequency = payload.get("frequency")
    horizon = payload.get("horizon")
    magasin = payload.get("magasin")
    # Managers must use their assigned store, never the store
    # selected in the Angular request.
    if user_role == "manager":
        connection = None
        cursor = None

        try:
            connection = get_db_connection()
            cursor = connection.cursor(dictionary=True)

            cursor.execute(
                "SELECT Nom_Magasin FROM dim_magasin WHERE id = %s",
                (store_id,)
            )
            store = cursor.fetchone()

            if not store:
                return jsonify({"error": "Magasin introuvable."}), 403

            magasin = store["Nom_Magasin"]

        finally:
            if cursor is not None:
                cursor.close()
            if connection is not None:
                connection.close()

    if target not in ["quantity", "revenue"]:
        return jsonify({"error": "Indicateur invalide."}), 400

    if frequency not in ["weekly", "monthly"]:
        return jsonify({"error": "Fréquence invalide."}), 400

    try:
        horizon = int(horizon)
    except (TypeError, ValueError):
        return jsonify({"error": "Horizon invalide."}), 400

    if horizon not in [4, 8, 12]:
        return jsonify({
            "error": "L'horizon doit être 4, 8 ou 12."
        }), 400

    try:
        data = load_sales()

        # Filter sales BEFORE building the time series.
        if magasin:
            if "nom_magasin" not in data.columns:
                return jsonify({
                    "error": "Colonne nom_magasin introuvable."
                }), 400

            magasin = str(magasin).strip()

            available_stores = (
                data["nom_magasin"]
                .dropna()
                .astype(str)
                .str.strip()
                .unique()
            )

            if magasin not in available_stores:
                return jsonify({
                    "error": "Magasin introuvable."
                }), 400

            data = data[
                data["nom_magasin"]
                .astype(str)
                .str.strip()
                .eq(magasin)
            ].copy()

        if data.empty:
            return jsonify({
                "error": "Aucune vente disponible pour ce magasin."
            }), 400

        # Build and forecast the selected store's time series.
        series = build_series(data, target, frequency)

        if series.empty:
            return jsonify({
                "error": "Aucune donnée exploitable pour cette prévision."
            }), 400

        results, model_name, validation = forecast_series(
            series, frequency, horizon, target
        )

        return jsonify({
            "target": target,
            "frequency": frequency,
            "horizon": horizon,
            "magasin": magasin or "Tous les magasins",
            "unit": "unités" if target == "quantity" else "TND estimés",
            "model": model_name,
            "data_through": series.index[-1].strftime("%Y-%m-%d"),
            "results": results,
            "validation": {
                "mae": round(validation["mae"], 2),
                "rmse": round(validation["rmse"], 2),
                "origins": validation["origins"],
                "method": "Rolling-origin multi-step validation"
            },
            "revenue_note": (
                "Chiffre d'affaires estimé à partir des prix disponibles "
                "et des remises ; il ne s'agit pas d'un chiffre d'affaires "
                "historique vérifié."
                if target == "revenue" else None
            )
        })

    except FileNotFoundError as exc:
        return jsonify({"error": str(exc)}), 500
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except Exception:
        app.logger.exception("Erreur pendant la prévision")
        return jsonify({
            "error": "Erreur pendant le calcul. Consultez le terminal Flask."
        }), 500

@app.route("/api/contact-client", methods=["POST"])
def contact_client():
    data = request.get_json(silent=True) or {}

    recipient = data.get("email", "").strip()
    subject = data.get("subject", "").strip()
    body = data.get("message", "").strip()

    if not recipient or not subject or not body:
        return jsonify({
            "success": False,
            "message": "Email, subject and message are required."
        }), 400

    try:
        message = Message(
            subject=subject,
            recipients=[recipient],
            body=body,
            sender=("Beecoders", app.config["MAIL_DEFAULT_SENDER"])
        )

        mail.send(message)

        return jsonify({
            "success": True,
            "message": "Email sent successfully."
        }), 200

    except Exception:
        app.logger.exception("Failed to send email")
        return jsonify({
            "success": False,
            "message": "Email could not be sent."
        }), 500

    
@app.route("/api/forecast/evaluation", methods=["POST"])
def forecast_evaluation():
    expected_secret = os.getenv("FLASK_INTERNAL_SECRET", "")
    received_secret = request.headers.get("X-Internal-Secret", "")

    if (
        not expected_secret
        or not received_secret
        or not hmac.compare_digest(expected_secret, received_secret)
    ):
        return jsonify({"error": "Accès non autorisé."}), 401

    user_role = request.headers.get("X-User-Role", "")

    if user_role not in ("admin", "manager", "director"):
        return jsonify({"error": "Rôle non autorisé."}), 403
    payload = request.get_json(silent=True) or {}

    target = payload.get("target")
    frequency = payload.get("frequency")
    horizon = payload.get("horizon")

    if target not in ["quantity", "revenue"]:
        return jsonify({"error": "Indicateur invalide."}), 400

    if frequency not in ["weekly", "monthly"]:
        return jsonify({"error": "Fréquence invalide."}), 400

    try:
        horizon = int(horizon)
    except (TypeError, ValueError):
        return jsonify({"error": "Horizon invalide."}), 400

    if horizon not in [4, 8, 12]:
        return jsonify({"error": "Horizon doit être 4, 8 ou 12."}), 400

    try:
        data = load_sales()
        series = build_series(data, target, frequency)

        records = evaluate_by_forecast_step(
            series, frequency, horizon
        )

        return jsonify({
            "target": target,
            "frequency": frequency,
            "horizon": horizon,
            "unit": "unités" if target == "quantity" else "TND estimés",
            "data_through": series.index[-1].strftime("%Y-%m-%d"),
            "evaluation": records
        })

    except FileNotFoundError as exc:
        return jsonify({"error": str(exc)}), 500
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except Exception:
        app.logger.exception("Erreur pendant l'évaluation")
        return jsonify({
            "error": "Erreur pendant l'évaluation. Consultez le terminal Flask."
        }), 500


@app.route("/api/clients", methods=["GET"])
def get_clients():
    # Only accept requests forwarded by our Node.js backend
    expected_secret = os.getenv("FLASK_INTERNAL_SECRET", "")
    received_secret = request.headers.get("X-Internal-Secret", "")

    if not expected_secret or not hmac.compare_digest(
        received_secret, expected_secret
    ):
        return jsonify({"error": "Accès non autorisé."}), 401

    user_role = request.headers.get("X-User-Role", "")

    if user_role not in ("admin", "manager", "user", "director"):
        return jsonify({"error": "Rôle non autorisé."}), 403

    store_id = None

    if user_role == "manager":
        try:
            store_id = int(request.headers.get("X-Store-Id", ""))
        except (TypeError, ValueError):
            return jsonify({"error": "Magasin non valide."}), 403

        if not 1 <= store_id <= 10:
            return jsonify({"error": "Magasin non valide."}), 403

    connection = None
    cursor = None

    try:
        connection = get_db_connection()
        cursor = connection.cursor(dictionary=True)

        if user_role == "manager":
            cursor.execute("""
                SELECT DISTINCT
                    c.id,
                    c.ID_Client,
                    c.Nom_Client,
                    c.Email,
                    c.Ville,
                    c.Pays
                FROM dim_client c
                INNER JOIN fact_ventes f
                    ON f.client_key = c.id
                WHERE f.magasin_key = %s
                ORDER BY c.Nom_Client ASC
            """, (store_id,))
        else:
            cursor.execute("""
                SELECT
                    id,
                    ID_Client,
                    Nom_Client,
                    Email,
                    Ville,
                    Pays
                FROM dim_client
                ORDER BY Nom_Client ASC
            """)

        clients = cursor.fetchall()
        return jsonify({"clients": clients}), 200

    except Exception:
        app.logger.exception("Erreur lors du chargement des clients")
        return jsonify({
            "error": "Impossible de récupérer les clients."
        }), 500

    finally:
        if cursor is not None:
            cursor.close()
        if connection is not None:
            connection.close()

def chatbot_number(value):
    if value is None:
        return 0
    if isinstance(value, Decimal):
        return float(value)
    return value
@app.route("/api/chatbot", methods=["POST"])
def chatbot():
    payload = request.get_json(silent=True) or {}
    question = payload.get("message", "")

    if not isinstance(question, str) or not question.strip():
        return jsonify({
            "answer": "Veuillez saisir une question."
        }), 400

    if len(question) > 500:
        
        return jsonify({
            "answer": "Votre question est trop longue (500 caractères maximum)."
        }), 400

    # Normalize the question for simple, deterministic intent matching.
    q = question.strip().lower()
    q = (
        q.replace("é", "e")
         .replace("è", "e")
         .replace("ê", "e")
         .replace("à", "a")
         .replace("ù", "u")
         .replace("ô", "o")
         .replace("î", "i")
         .replace("ï", "i")
         .replace("ç", "c")
    )

    connection = None
    cursor = None

    try:
        connection = get_db_connection()
        cursor = connection.cursor(dictionary=True)

        # 1. Overall sales summary.
        if any(term in q for term in [
            "resume des ventes", "chiffre d'affaires total",
            "ca total", "combien de ventes", "quantite totale",
            "statistiques generales", "total des ventes"
        ]):
            cursor.execute("""
                SELECT
                    COUNT(*) AS nombre_ventes,
                    COUNT(DISTINCT client_key) AS clients_actifs,
                    SUM(quantite) AS quantite_totale,
                    ROUND(SUM(quantite * p.prix_tnd), 2)
                        AS ca_brut,
                    ROUND(SUM(
                        quantite * p.prix_tnd *
                        (1 - CASE
                            WHEN remise > 1 THEN remise / 100
                            ELSE remise
                        END)
                    ), 2) AS ca_estime_net
                FROM fact_ventes f
                JOIN dim_produit p ON f.produit_key = p.id
            """)

            row = cursor.fetchone()

            return jsonify({
                "answer": (
                    f"Voici le résumé des ventes : "
                    f"{row['nombre_ventes']} transactions, "
                    f"{row['clients_actifs']} clients ayant acheté, "
                    f"{row['quantite_totale']} unités vendues. "
                    f"Le chiffre d'affaires avant remises est de "
                    f"{row['ca_brut']:.2f} TND. "
                    f"Après application de la remise enregistrée, "
                    f"le chiffre d'affaires estimé est de "
                    f"{row['ca_estime_net']:.2f} TND."
                ),
                "data": {
                    key: chatbot_number(value)
                    for key, value in row.items()
                }
            })

        # 2. Best-selling products by estimated revenue.
        if any(term in q for term in [
            "meilleurs produits", "produits les plus vendus",
            "top produits", "produits performants",
            "produits qui vendent le plus",
            "produits les plus rentables"
        ]):
            cursor.execute("""
                SELECT
                    p.nom_produit,
                    p.categorie,
                    SUM(f.quantite) AS quantite_vendue,
                    ROUND(SUM(
                        f.quantite * p.prix_tnd *
                        (1 - CASE
                            WHEN f.remise > 1 THEN f.remise / 100
                            ELSE f.remise
                        END)
                    ), 2) AS ca_estime
                FROM fact_ventes f
                JOIN dim_produit p ON f.produit_key = p.id
                GROUP BY p.id, p.nom_produit, p.categorie
                ORDER BY ca_estime DESC
                LIMIT 5
            """)

            rows = cursor.fetchall()

            if not rows:
                return jsonify({
                    "answer": "Aucun produit trouvé dans les ventes."
                })

            details = "\n".join(
                f"{i}. {r['nom_produit']} — "
                f"{r['quantite_vendue']} unités, "
                f"{r['ca_estime']:.2f} TND estimés"
                for i, r in enumerate(rows, start=1)
            )

            return jsonify({
                "answer": "Top 5 des produits par chiffre d'affaires estimé :\n"
                          + details,
                "data": rows
            })

        # 3. Sales by city.
        if any(term in q for term in [
            "par ville", "quelle ville", "villes",
            "ville performante", "ventes par ville",
            "meilleure ville"
        ]):
            cursor.execute("""
                SELECT
                    c.Ville AS ville,
                    COUNT(*) AS nombre_ventes,
                    SUM(f.quantite) AS quantite_vendue,
                    ROUND(SUM(
                        f.quantite * p.prix_tnd *
                        (1 - CASE
                            WHEN f.remise > 1 THEN f.remise / 100
                            ELSE f.remise
                        END)
                    ), 2) AS ca_estime
                FROM fact_ventes f
                JOIN dim_client c ON f.client_key = c.id
                JOIN dim_produit p ON f.produit_key = p.id
                WHERE c.Ville IS NOT NULL AND TRIM(c.Ville) <> ''
                GROUP BY c.Ville
                ORDER BY ca_estime DESC
                LIMIT 10
            """)


            rows = cursor.fetchall()

            details = "\n".join(
                f"- {r['ville']} : {r['ca_estime']:.2f} TND estimés "
                f"({r['nombre_ventes']} ventes)"
                for r in rows
            )

            return jsonify({
                "answer": "Ventes par ville, classées par chiffre d'affaires estimé :\n"
                          + (details or "Aucune donnée disponible."),
                "data": rows
            })

        # 4. Sales by store.
        if any(term in q for term in [
            "magasins", "par magasin", "meilleur magasin",
            "magasin le plus performant", "ventes par magasin"
        ]):
            cursor.execute("""
                SELECT
                    m.Nom_Magasin AS magasin,
                    m.Ville AS ville,
                    COUNT(*) AS nombre_ventes,
                    SUM(f.quantite) AS quantite_vendue,
                    ROUND(SUM(
                        f.quantite * p.prix_tnd *
                        (1 - CASE
                            WHEN f.remise > 1 THEN f.remise / 100
                            ELSE f.remise
                        END)
                    ), 2) AS ca_estime
                FROM fact_ventes f
                JOIN dim_magasin m ON f.magasin_key = m.id
                JOIN dim_produit p ON f.produit_key = p.id
                GROUP BY m.id, m.Nom_Magasin, m.Ville
                ORDER BY ca_estime DESC
            """)

            rows = cursor.fetchall()

            details = "\n".join(
                f"- {r['magasin']} ({r['ville']}) : "
                f"{r['ca_estime']:.2f} TND estimés"
                for r in rows
            )

            return jsonify({
                "answer": "Performance des magasins :\n"
                          + (details or "Aucune donnée disponible."),
                "data": rows
            })

        # 5. Sales by product category.
        if any(term in q for term in [
            "categorie", "categories", "sous-categorie",
            "sous categorie", "ventes par categorie"
        ]):
            cursor.execute("""
                SELECT
                    p.categorie,
                    SUM(f.quantite) AS quantite_vendue,
                    ROUND(SUM(
                        f.quantite * p.prix_tnd *
                        (1 - CASE
                            WHEN f.remise > 1 THEN f.remise / 100
                            ELSE f.remise
                        END)
                    ), 2) AS ca_estime
                FROM fact_ventes f
                JOIN dim_produit p ON f.produit_key = p.id
                GROUP BY p.categorie
                ORDER BY ca_estime DESC
            """)

            rows = cursor.fetchall()

            details = "\n".join(
                f"- {r['categorie'] or 'Sans catégorie'} : "
                f"{r['ca_estime']:.2f} TND estimés, "
                f"{r['quantite_vendue']} unités"
                for r in rows
            )

            return jsonify({
                "answer": "Performance par catégorie :\n"
                          + (details or "Aucune donnée disponible."),
                "data": rows
            })

        return jsonify({
            "answer": (
                "Je peux actuellement analyser le résumé des ventes, "
                "les meilleurs produits, les ventes par ville, "
                "les magasins et les catégories. "
                "Essayez par exemple : « Quels sont les meilleurs produits ? »"
            )
        })

    except Exception:
        app.logger.exception("Erreur du chatbot")
        return jsonify({
            "answer": (
                "Je n'ai pas pu analyser les données. "
                "Vérifiez la connexion MariaDB et les tables."
            )
        }), 500

    finally:
        if cursor is not None:
            cursor.close()
        if connection is not None:
            connection.close()



# ============================
# BEE CODERS AI CHATBOT
# Ollama + MariaDB
# ============================

import json
import urllib.request
import urllib.error

OLLAMA_URL = "http://localhost:11434/api/chat"
OLLAMA_MODEL = "qwen2.5:3b"


def ask_local_ollama(messages, json_mode=False):
    payload = {
        "model": OLLAMA_MODEL,
        "messages": messages,
        "stream": False
    }

    if json_mode:
        payload["format"] = "json"

    req = urllib.request.Request(
        OLLAMA_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST"
    )

    with urllib.request.urlopen(req, timeout=120) as response:
        result = json.loads(response.read().decode("utf-8"))

    return result["message"]["content"]


@app.route("/api/chatbot-ai", methods=["POST"])
def chatbot_ai():
    connection = None
    cursor = None

    # Allow requests only from the trusted Node.js backend
    expected_secret = os.getenv("FLASK_INTERNAL_SECRET", "")
    received_secret = request.headers.get("X-Internal-Secret", "")

    if (
        not expected_secret
        or not received_secret
        or not __import__("hmac").compare_digest(
            expected_secret, received_secret
        )
    ):
        return jsonify({"error": "Accès non autorisé."}), 401

    # Read the authenticated user's role and assigned store
    user_role = request.headers.get("X-User-Role", "")
    store_header = request.headers.get("X-Store-Id", "")

    if user_role not in ("admin", "manager", "user", "director"):
        return jsonify({"error": "Rôle non autorisé."}), 403

    store_id = None

    if user_role == "manager":
        try:
            store_id = int(store_header)
            if store_id < 1 or store_id > 10:
                raise ValueError()
        except (TypeError, ValueError):
            return jsonify({"error": "Magasin invalide."}), 403

    try:
        body = request.get_json(force=True)

        if not isinstance(body, dict):
            return jsonify({
                "error": "Le corps de la requête doit être un objet JSON."
            }), 400

        question = body.get("message", "")

        if not isinstance(question, str):
            return jsonify({
                "error": "Le message doit être du texte."
            }), 400

        question = question.strip()

        if not question:
            return jsonify({
                "error": "Veuillez saisir une question."
            }), 400

        if len(question) > 500:
            
            return jsonify({
                "error": "Question trop longue."
            }), 400
         
        # SECURITY: A manager can only ask about their assigned store.
        # Check this BEFORE calling Ollama or running any sales query.
        if user_role == "manager":
            store_conn = None
            store_cursor = None

            try:
                store_conn = get_db_connection()
                store_cursor = store_conn.cursor(dictionary=True)

                store_cursor.execute("""
                    SELECT id, Nom_Magasin
                    FROM dim_magasin
                """)
                stores = store_cursor.fetchall()

                own_store = next(
                    (
                        s for s in stores
                        if int(s["id"]) == store_id
                    ),
                    None
                )

                if not own_store:
                    return jsonify({
                        "answer": "Votre magasin assigné est introuvable. Contactez l'administrateur.",
                        "intent": "access_denied",
                        "source": "Backend security"
                    }), 403

                # Normalize accents and case before comparing names.
                import unicodedata

                def normalize_store_text(value):
                    value = unicodedata.normalize(
                        "NFKD", str(value or "")
                    )
                    value = "".join(
                        ch for ch in value
                        if not unicodedata.combining(ch)
                    )
                    return value.casefold()

                normalized_question = normalize_store_text(question)
                own_store_name = normalize_store_text(
                    own_store["Nom_Magasin"]
                )

                # If another store is explicitly named, refuse the request.
                for store in stores:
                    store_name = str(
                        store.get("Nom_Magasin") or ""
                    ).strip()

                    if not store_name:
                        continue

                    normalized_name = normalize_store_text(store_name)

                    if (
                        int(store["id"]) != store_id
                        and normalized_name in normalized_question
                    ):
                        return jsonify({
                            "answer": (
                                "Désolé, vous ne pouvez consulter que "
                                f"les données de votre magasin "
                                f"{own_store['Nom_Magasin']}. "
                                "Vous n'êtes pas autorisé à consulter "
                                f"les données du magasin {store_name}."
                            ),
                            "intent": "access_denied",
                            "source": "Backend security"
                        }), 403

            finally:
                if store_cursor is not None:
                    store_cursor.close()
                if store_conn is not None:
                    store_conn.close()

        
    
        system_prompt = """
Tu es le classificateur de Bee Coders Assistant.
Classe la question dans UNE seule catégorie.

Catégories autorisées :
summary, top_products_revenue, top_products_quantity,
sales_by_city, sales_by_store, sales_by_category,
sales_by_month, top_clients, general.

Règles :
- summary : chiffre d'affaires total, résumé global, nombre de ventes.
- top_products_revenue : produits les plus rentables par chiffre d'affaires.
- top_products_quantity : produits les plus vendus en quantité.
- sales_by_city : ventes par ville.
- sales_by_store : ventes par magasin.
- sales_by_category : ventes par catégorie.
- sales_by_month : évolution mensuelle.
- top_clients : meilleurs clients par dépenses.
- general : salutations, remerciements, questions générales,
  KPI, BI, Power BI, SQL, concepts métier et autres questions générales.

Retourne uniquement un JSON valide, par exemple :
{"intent":"general"}
"""

        raw = ask_local_ollama(
            [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": question}
            ],
            json_mode=True
        )

        try:
            intent = json.loads(raw).get("intent", "general")
        except (json.JSONDecodeError, AttributeError):
            intent = "general"

        allowed = {
            "summary",
            "top_products_revenue",
            "top_products_quantity",
            "sales_by_city",
            "sales_by_store",
            "sales_by_category",
            "sales_by_month",
            "top_clients",
            "general"
        }

        if intent not in allowed:
            intent = "general"

        if intent == "general":
            general_prompt = """
Tu es Bee Coders Assistant, un assistant IA intégré
à une application de Business Intelligence.

Réponds toujours en français, de façon naturelle,
claire et professionnelle.

Tu peux répondre aux salutations et expliquer la BI,
les KPI, SQL, Power BI, les données et l'analyse commerciale.

Pour les questions générales, utilise tes connaissances.
N'invente jamais de chiffres concernant les ventes Bee Coders.
Si la question nécessite des données réelles de l'entreprise,
précise que ces données doivent être consultées dans la base.
"""

            answer = ask_local_ollama([
                {"role": "system", "content": general_prompt},
                {"role": "user", "content": question}
            ])

            return jsonify({
                "answer": answer,
                "intent": "general",
                "source": "Ollama"
            })

        connection = get_db_connection()
        cursor = connection.cursor(dictionary=True)

        discount = """
            CASE
                WHEN f.remise > 1 THEN f.remise / 100.0
                ELSE f.remise
            END
        """

        
        revenue = f"""
            SUM(
                f.quantite
                * COALESCE(p.prix_tnd, 0)
                * (1 - ({discount}))
            )
        """
        store_filter = (
            " WHERE f.magasin_key = %s"
            if user_role == "manager"
            else ""
        )

        queries = {
            "summary": f"""
                SELECT
                    COUNT(*) AS nombre_ventes,
                    COUNT(DISTINCT f.client_key) AS clients_acheteurs,
                    COUNT(DISTINCT f.produit_key) AS produits_vendus,
                    COALESCE(SUM(f.quantite), 0) AS quantite_totale,
                    COALESCE({revenue}, 0) AS ca_estime
                FROM fact_ventes f
                LEFT JOIN dim_produit p ON p.id = f.produit_key
                {store_filter}
            """,

            "top_products_revenue": f"""
                SELECT
                    p.nom_produit AS produit,
                    SUM(f.quantite) AS quantite_vendue,
                    {revenue} AS ca_estime
                FROM fact_ventes f
                JOIN dim_produit p ON p.id = f.produit_key
                {store_filter} 
                GROUP BY p.id, p.nom_produit
                ORDER BY ca_estime DESC
                LIMIT 5
                 
            """,

            "top_products_quantity": f"""
                SELECT
                    p.nom_produit AS produit,
                    SUM(f.quantite) AS quantite_vendue,
                    {revenue} AS ca_estime
                FROM fact_ventes f
                JOIN dim_produit p ON p.id = f.produit_key
                {store_filter} 
                GROUP BY p.id, p.nom_produit
                ORDER BY quantite_vendue DESC
                LIMIT 5
            """,

            "sales_by_city": f"""
                SELECT
                    c.Ville AS ville,
                    COUNT(*) AS nombre_ventes,
                    SUM(f.quantite) AS quantite_vendue,
                    {revenue} AS ca_estime
                FROM fact_ventes f
                JOIN dim_client c ON c.id = f.client_key
                JOIN dim_produit p ON p.id = f.produit_key
                {store_filter}
                GROUP BY c.Ville
                ORDER BY ca_estime DESC
                LIMIT 10
            """,

            "sales_by_store": f"""
                SELECT
                    m.Nom_Magasin AS magasin,
                    m.Ville AS ville,
                    COUNT(*) AS nombre_ventes,
                    SUM(f.quantite) AS quantite_vendue,
                    {revenue} AS ca_estime
                FROM fact_ventes f
                JOIN dim_magasin m ON m.id = f.magasin_key
                JOIN dim_produit p ON p.id = f.produit_key
                {store_filter}
                GROUP BY m.id, m.Nom_Magasin, m.Ville
                ORDER BY ca_estime DESC
                LIMIT 10
            """,

            "sales_by_category": f"""
                SELECT
                    p.categorie AS categorie,
                    COUNT(*) AS nombre_ventes,
                    SUM(f.quantite) AS quantite_vendue,
                    {revenue} AS ca_estime
                FROM fact_ventes f
                JOIN dim_produit p ON p.id = f.produit_key
                {store_filter}
                GROUP BY p.categorie
                ORDER BY ca_estime DESC
            """,

            "sales_by_month": f"""
                SELECT
                    d.annee AS annee,
                    d.mois AS mois,
                    MAX(d.nom_mois) AS nom_mois,
                    COUNT(*) AS nombre_ventes,
                    SUM(f.quantite) AS quantite_vendue,
                    {revenue} AS ca_estime
                FROM fact_ventes f
                JOIN dim_date d ON d.id = f.date_key
                JOIN dim_produit p ON p.id = f.produit_key
                {store_filter}
                GROUP BY d.annee, d.mois
                ORDER BY d.annee, d.mois
                LIMIT 36
            """,

            "top_clients": f"""
                SELECT
                    c.Nom_Client AS client,
                    COUNT(*) AS nombre_achats,
                    {revenue} AS ca_estime
                FROM fact_ventes f
                JOIN dim_client c ON c.id = f.client_key
                JOIN dim_produit p ON p.id = f.produit_key
                {store_filter}
                GROUP BY c.id, c.Nom_Client
                ORDER BY ca_estime DESC
                LIMIT 5
            """
        }

        if user_role == "manager":
            cursor.execute(queries[intent], (store_id,))
        else:
            cursor.execute(queries[intent])

        rows = cursor.fetchall()

        explanation_prompt = """
Tu es Bee Coders Assistant, un assistant commercial.
Réponds toujours en français, de façon claire et professionnelle.

Les résultats fournis viennent de la base de données.
Utilise uniquement les valeurs présentes dans ces résultats.
N'invente aucun chiffre ou nom.
Si les résultats sont vides, indique-le.
Le chiffre d'affaires est estimé à partir des prix du référentiel
produit et des remises enregistrées : ne le présente pas comme
un montant historique exact.

IMPORTANT POUR LES DEVISES :
- Affiche tous les montants en dinars tunisiens (TND).
- Utilise le suffixe "TND" après chaque montant monétaire.
- N'affiche jamais le symbole € ou le code EUR.
- Ne convertis pas les montants une seconde fois.
- Conserve les valeurs numériques fournies par le calcul SQL.
- Affiche les montants avec trois décimales.
Ne révèle pas les adresses e-mail ou autres données personnelles.
"""

        answer = ask_local_ollama([
            {"role": "system", "content": explanation_prompt},
            {
                "role": "user",
                "content": (
                    f"Question : {question}\n"
                    f"Résultats SQL : "
                    f"{json.dumps(rows, ensure_ascii=False, default=str)}"
                )
            }
        ])

        return jsonify({
            "answer": answer,
            "intent": intent,
            "source": "MariaDB + Ollama"
        })

    except urllib.error.URLError:
        app.logger.exception("Ollama connection failed")
        return jsonify({
            "error": "Ollama ne répond pas. Vérifiez qu'il est démarré."
        }), 503

    except Exception:
        app.logger.exception("AI chatbot failed")
        return jsonify({
            "error": "Erreur pendant l'analyse. Consultez le terminal Flask."
        }), 500

    finally:
        if cursor is not None:
            cursor.close()

        if connection is not None:
            connection.close()

            
@app.route('/api/catalogue-produits', methods=['GET'])
def catalogue_produits():
    # Only the authenticated Node.js backend may call this endpoint.
    expected_secret = os.getenv("FLASK_INTERNAL_SECRET", "")
    received_secret = request.headers.get("X-Internal-Secret", "")

    if (
        not expected_secret
        or not received_secret
        or not hmac.compare_digest(received_secret, expected_secret)
    ):
        return jsonify({"error": "Accès interdit."}), 403

    role = request.headers.get("X-User-Role", "")
    store_id_header = request.headers.get("X-Store-Id", "")

    if role not in ("admin", "manager", "user", "director"):
        return jsonify({"error": "Rôle non autorisé."}), 403

    store_id = None

    if role == "manager":
        try:
            store_id = int(store_id_header)
            if store_id <= 0:
                raise ValueError()
        except (TypeError, ValueError):
            return jsonify({"error": "Magasin invalide."}), 400
    connection = None
    cursor = None

    try:
        connection = get_db_connection()
        cursor = connection.cursor(dictionary=True)

        if role == "manager":
            query = """
                SELECT
                    p.id,
                    p.produit_id,
                    p.nom_produit,
                    p.categorie,
                    p.sous_categorie,
                    p.marque,
                    COALESCE(p.prix_tnd, 0) AS prix_tnd,
                    p.prix AS prix_origine,
                    p.devise AS devise,
                    COALESCE(SUM(f.quantite), 0) AS quantite_vendue,
                    COALESCE(
                        SUM(
                            f.quantite
                            * COALESCE(p.prix_tnd, 0)
                            * (
                                1 - CASE
                                    WHEN f.remise > 1 THEN f.remise / 100.0
                                    ELSE COALESCE(f.remise, 0)
                                END
                            )
                        ),
                        0
                    ) AS chiffre_affaires
                FROM dim_produit p
                INNER JOIN fact_ventes f
                    ON f.produit_key = p.id
                   AND f.magasin_key = %s
                GROUP BY
                    p.id,
                    p.produit_id,
                    p.nom_produit,
                    p.categorie,
                    p.sous_categorie,
                    p.marque,
                    p.prix_tnd,
                    p.prix,
                    p.devise
                ORDER BY chiffre_affaires DESC
            """
            cursor.execute(query, (store_id,))

        else:
            # Admin and regular-user catalogue retain the existing
            # all-store behavior.
            query = """
                SELECT
                    p.id,
                    p.produit_id,
                    p.nom_produit,
                    p.categorie,
                    p.sous_categorie,
                    p.marque,
                    COALESCE(p.prix_tnd, 0) AS prix_tnd,
                    p.prix AS prix_origine,
                    p.devise AS devise,
                    COALESCE(SUM(f.quantite), 0) AS quantite_vendue,
                    COALESCE(
                        SUM(
                            f.quantite
                            * COALESCE(p.prix_tnd, 0)
                            * (
                                1 - CASE
                                    WHEN f.remise > 1 THEN f.remise / 100.0
                                    ELSE COALESCE(f.remise, 0)
                                END
                            )
                        ),
                        0
                    ) AS chiffre_affaires
                FROM dim_produit p
                LEFT JOIN fact_ventes f
                    ON f.produit_key = p.id
                GROUP BY
                    p.id,
                    p.produit_id,
                    p.nom_produit,
                    p.categorie,
                    p.sous_categorie,
                    p.marque,
                    p.prix_tnd,
                    p.prix,
                    p.devise
                ORDER BY chiffre_affaires DESC
            """
            cursor.execute(query)

        rows = cursor.fetchall()

        # Classer les produits selon leur quantité réellement vendue.
        quantites = sorted(
            [int(row['quantite_vendue'] or 0) for row in rows],
            reverse=True
        )

        seuil_performant = (
            quantites[max(0, int(len(quantites) * 0.25) - 1)]
            if quantites else 0
        )

        seuil_moyen = (
            quantites[max(0, int(len(quantites) * 0.75) - 1)]
            if quantites else 0
        )

        produits = []
        taux_change, source_taux, maj_taux = get_eur_tnd_rate()

        for row in rows:
            quantite = int(row['quantite_vendue'] or 0)

            if quantite == 0:
                performance = 'Faible'
            elif quantite >= seuil_performant:
                performance = 'Performant'
            elif quantite >= seuil_moyen:
                performance = 'Moyen'
            else:
                performance = 'Faible'

            categorie = row['categorie'] or 'Non catégorisé'

            # Images illustratives selon le type de produit
            nom_produit = (
                row.get('nom_produit') or ''
            ).strip().lower()

            images = {
                'tablettes': 'https://images.unsplash.com/photo-1544244015-0df4b3ffc6b0?auto=format&fit=crop&w=800&q=80',
                'téléphones': 'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=800&q=80',
                'telephones': 'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=800&q=80',
                'casques': 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=800&q=80',
                'écrans': 'https://images.unsplash.com/photo-1527443224154-c4a3942d3acf?auto=format&fit=crop&w=800&q=80',
                'ecrans': 'https://images.unsplash.com/photo-1527443224154-c4a3942d3acf?auto=format&fit=crop&w=800&q=80',
                'claviers': 'https://images.unsplash.com/photo-1587829741301-dc798b83add3?auto=format&fit=crop&w=800&q=80',
                'pc': 'https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=800&q=80',
                'montres': 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=800&q=80',
                'sacs': 'https://images.unsplash.com/photo-1553062407-98eeb64c6a62?auto=format&fit=crop&w=800&q=80',
                'lunettes': 'https://images.unsplash.com/photo-1511499767150-a48a237f0083?auto=format&fit=crop&w=800&q=80',
                'consoles': 'https://images.unsplash.com/photo-1606144042614-b2417e99c4e3?auto=format&fit=crop&w=800&q=80',
                'jouets': 'https://images.unsplash.com/photo-1596461404969-9ae70f2830c1?auto=format&fit=crop&w=800&q=80',
                'jeux de société': 'https://images.unsplash.com/photo-1610890716171-6b1bb98ffd09?auto=format&fit=crop&w=800&q=80',
                'vaisselle': 'https://images.unsplash.com/photo-1610701596007-11502861dcfa?auto=format&fit=crop&w=800&q=80',
                'meubles': 'https://images.unsplash.com/photo-1494438639946-1ebd1d20bf85?auto=format&fit=crop&w=800&q=80',
                'décoration': 'https://images.unsplash.com/photo-1494438639946-1ebd1d20bf85?auto=format&fit=crop&w=800&q=80',
                'decoration': 'https://images.unsplash.com/photo-1494438639946-1ebd1d20bf85?auto=format&fit=crop&w=800&q=80',
            }

            image = next(
                (
                    url
                    for type_produit, url in sorted(
                        images.items(),
                        key=lambda item: len(item[0]),
                        reverse=True
                    )
                    if nom_produit.startswith(type_produit)
                ),
                'https://images.unsplash.com/photo-1494438639946-1ebd1d20bf85?auto=format&fit=crop&w=800&q=80'
            )

            # Prix en dinars recalculé avec le taux EUR/TND du jour pour les
            # produits tarifés en euros ; prix stocké pour les autres.
            devise_origine = (row.get('devise') or 'TND').upper()
            if devise_origine == 'EUR' and row.get('prix_origine') is not None:
                prix_tnd_actuel = round(
                    float(row['prix_origine']) * taux_change, 3
                )
            else:
                prix_tnd_actuel = round(float(row['prix_tnd'] or 0), 3)

            produits.append({
                'id': str(row['produit_id'] or row['id']),
                'nom': row['nom_produit'] or 'Produit sans nom',
                'categorie': categorie,
                'marque': row['marque'] or 'Non renseignée',
                'prix': prix_tnd_actuel,
                'devise': devise_origine,
                'prixOrigine': (
                    round(float(row['prix_origine']), 2)
                    if devise_origine == 'EUR'
                    and row.get('prix_origine') is not None else None
                ),
                'tauxChange': (
                    round(taux_change, 4) if devise_origine == 'EUR' else None
                ),
                'tauxSource': source_taux if devise_origine == 'EUR' else None,
                'tauxMaj': maj_taux if devise_origine == 'EUR' else None,
                'quantiteVendue': quantite,
                'chiffreAffaires': round(
                    float(row['chiffre_affaires'] or 0), 3
                ),
                'performance': performance,
                'image': image,
                'description': (
                    f"{row['sous_categorie'] or categorie} "
                    f"- Référence : {row['produit_id'] or row['id']}"
                )
            })

        return jsonify(produits), 200

    except Exception as e:
        app.logger.exception("Erreur catalogue produits")
        return jsonify({
            'error': 'Impossible de charger le catalogue des produits.'
        }), 500

    finally:
        if cursor is not None:
            cursor.close()
        if connection is not None:
            connection.close()


# ==========================================
# NEW PRODUCT OPPORTUNITIES — ADMIN API
# ==========================================

def verify_director_request():
    """Allow only authenticated Director requests forwarded by Node.js."""
    expected_secret = os.getenv("FLASK_INTERNAL_SECRET", "")
    received_secret = request.headers.get("X-Internal-Secret", "")

    if (
        not expected_secret
        or not received_secret
        or not hmac.compare_digest(expected_secret, received_secret)
    ):
        return False, (
            jsonify({"error": "Accès non autorisé."}),
            401
        )

    if request.headers.get("X-User-Role", "") != "director":
        return False, (
            jsonify({"error": "Accès réservé au directeur."}),
            403
        )

    return True, None

@app.route("/api/sales-filter-options", methods=["GET"])
def sales_filter_options():
    import hmac

    expected_secret = os.getenv("FLASK_INTERNAL_SECRET", "")
    received_secret = request.headers.get("X-Internal-Secret", "")

    if (
        not expected_secret
        or not received_secret
        or not hmac.compare_digest(expected_secret, received_secret)
    ):
        return jsonify({"error": "Accès interdit."}), 403

    role = request.headers.get("X-User-Role", "")
    store_header = request.headers.get("X-Store-Id", "")

    if role not in ("admin", "manager", "director"):
        return jsonify({"error": "Rôle non autorisé."}), 403

    store_id = None

    if role == "manager":
        try:
            store_id = int(store_header)
            if not 1 <= store_id <= 10:
                raise ValueError()
        except (TypeError, ValueError):
            return jsonify({"error": "Magasin invalide."}), 403

    connection = None
    cursor = None

    try:
        connection = get_db_connection()
        cursor = connection.cursor(dictionary=True)

        if role == "manager":
            # Only show product filters relevant to this manager's store.
            cursor.execute("""
                SELECT DISTINCT
                    p.categorie AS category,
                    p.sous_categorie AS subcategory
                FROM dim_produit p
                INNER JOIN fact_ventes f
                    ON f.produit_key = p.id
                WHERE f.magasin_key = %s
                  AND p.categorie IS NOT NULL
                  AND TRIM(p.categorie) <> ''
                ORDER BY p.categorie, p.sous_categorie
            """, (store_id,))

            product_rows = cursor.fetchall()

            cursor.execute("""
                SELECT DISTINCT Ville AS city
                FROM dim_magasin
                WHERE id = %s
                  AND Ville IS NOT NULL
                  AND TRIM(Ville) <> ''
            """, (store_id,))

        else:
            cursor.execute("""
                SELECT DISTINCT
                    categorie AS category,
                    sous_categorie AS subcategory
                FROM dim_produit
                WHERE categorie IS NOT NULL
                  AND TRIM(categorie) <> ''
                ORDER BY categorie, sous_categorie
            """)

            product_rows = cursor.fetchall()

            cursor.execute("""
                SELECT DISTINCT Ville AS city
                FROM dim_magasin
                WHERE Ville IS NOT NULL
                  AND TRIM(Ville) <> ''
                ORDER BY Ville
            """)

        city_rows = cursor.fetchall()

        products = [
            {
                "category": row["category"],
                "subcategory": row["subcategory"]
            }
            for row in product_rows
        ]

        categories = sorted({
            row["category"]
            for row in products
            if row["category"]
        })

        subcategories = [
            {
                "category": row["category"],
                "subcategory": row["subcategory"]
            }
            for row in products
            if row["subcategory"]
        ]

        cities = sorted({
            row["city"]
            for row in city_rows
            if row["city"]
        })

        return jsonify({
            "categories": categories,
            "subcategories": subcategories,
            "cities": cities
        }), 200

    except Exception:
        app.logger.exception("Erreur options des filtres de ventes")
        return jsonify({
            "error": "Impossible de charger les filtres des ventes."
        }), 500

    finally:
        if cursor is not None:
            cursor.close()
        if connection is not None:
            connection.close()

            
@app.route("/api/product-candidates", methods=["GET", "POST", "PATCH"])
def product_candidates_api():
    authorized, error_response = verify_director_request()

    if not authorized:
        return error_response

    connection = None
    cursor = None

    try:
        connection = get_db_connection()
        cursor = connection.cursor(dictionary=True)

        # GET: retrieve candidate products for the admin dashboard.
        if request.method == "GET":
            cursor.execute("""
                SELECT
                    candidate_id,
                    product_name,
                    image_url,
                    brand,
                    category,
                    description,
                    estimated_price,
                    currency,
                    source_url,
                    market_evidence,
                    opportunity_score,
                    status,
                    created_at
                FROM product_candidates
                ORDER BY opportunity_score DESC, created_at DESC
            """)

            rows = cursor.fetchall()

            # Convert database values into JSON-compatible values.
            candidates = []

            for row in rows:
                candidate = {
                    key: (
                        float(value)
                        if isinstance(value, Decimal)
                        else value.isoformat()
                        if hasattr(value, "isoformat")
                        else value
                    )
                    for key, value in row.items()
                }

                # Prix en dinars calculé avec le taux du jour ; le prix et
                # la devise d'origine restent inchangés.
                price = candidate.get("estimated_price")
                currency = (candidate.get("currency") or "").upper()
                candidate["estimated_price_tnd"] = None
                candidate["tnd_rate"] = None
                candidate["tnd_rate_source"] = None
                candidate["tnd_rate_updated"] = None

                if price is not None and currency and currency != "TND":
                    rate, source, updated = get_tnd_rate(currency)
                    if rate:
                        candidate["estimated_price_tnd"] = round(
                            float(price) * rate, 2
                        )
                        candidate["tnd_rate"] = round(rate, 4)
                        candidate["tnd_rate_source"] = source
                        candidate["tnd_rate_updated"] = updated

                candidates.append(candidate)

            return jsonify({"candidates": candidates}), 200
         
        # PATCH: update an existing candidate's review status.
        if request.method == "PATCH":
            payload = request.get_json(silent=True)

            if not isinstance(payload, dict):
                return jsonify({"error": "Objet JSON invalide."}), 400

            candidate_id = payload.get("candidate_id")
            new_status = payload.get("status")

            if (
                isinstance(candidate_id, bool)
                or not isinstance(candidate_id, int)
                or candidate_id <= 0
            ):
                return jsonify({
                    "error": "Identifiant de produit invalide."
                }), 400

            if new_status not in ("Approved", "Review"):
                return jsonify({
                    "error": "Statut non autorisé."
                }), 400

            cursor.execute("""
                SELECT status
                FROM product_candidates
                WHERE candidate_id = %s
                LIMIT 1
            """, (candidate_id,))

            existing = cursor.fetchone()

            if not existing:
                return jsonify({
                    "error": "Cette opportunité n'existe pas."
                }), 404

            if existing["status"] not in ("Pending", "Review"):
                return jsonify({
                    "error": "Cette opportunité ne peut plus être modifiée."
                }), 409

            cursor.execute("""
                UPDATE product_candidates
                SET status = %s
                WHERE candidate_id = %s
            """, (new_status, candidate_id))

            connection.commit()

            message = (
                "Produit approuvé avec succès."
                if new_status == "Approved"
                else "Produit envoyé à l'approfondissement."
            )

            return jsonify({
                "success": True,
                "message": message,
                "candidate_id": candidate_id,
                "status": new_status
            }), 200

        # POST: allow an admin to register a researched candidate.
        payload = request.get_json(silent=True)

        if not isinstance(payload, dict):
            return jsonify({"error": "Objet JSON invalide."}), 400

        product_name = payload.get("product_name")

        if not isinstance(product_name, str) or not product_name.strip():
            return jsonify({
                "error": "Le nom du produit est obligatoire."
            }), 400

        product_name = product_name.strip()

        if len(product_name) > 255:
            return jsonify({
                "error": "Le nom du produit est trop long."
            }), 400

        brand = payload.get("brand")
        category = payload.get("category")
        description = payload.get("description")
        source_url = payload.get("source_url")
        market_evidence = payload.get("market_evidence")
        currency = payload.get("currency", "EUR")

        for field, value, max_length in [
            ("brand", brand, 150),
            ("category", category, 100),
            ("currency", currency, 10),
        ]:
            if value is not None and (
                not isinstance(value, str) or len(value) > max_length
            ):
                return jsonify({
                    "error": f"Valeur invalide pour {field}."
                }), 400

        if currency not in ("EUR", "TND", "USD"):
            return jsonify({"error": "Devise non prise en charge."}), 400

        for field, value in [
            ("description", description),
            ("source_url", source_url),
            ("market_evidence", market_evidence),
        ]:
            if value is not None and not isinstance(value, str):
                return jsonify({
                    "error": f"Valeur invalide pour {field}."
                }), 400

        estimated_price = payload.get("estimated_price")

        if estimated_price is not None:
            try:
                estimated_price = Decimal(str(estimated_price))
                if (
                    not estimated_price.is_finite()
                    or estimated_price < 0
                    or estimated_price > Decimal("99999999.99")
                ):
                    raise ValueError()
            except Exception:
                return jsonify({
                    "error": "Prix estimé invalide."
                }), 400

        # Do not register an existing product as a new opportunity.
        # Compare names without regard to case or surrounding spaces.
        cursor.execute("""
            SELECT produit_id, nom_produit
            FROM dim_produit
            WHERE LOWER(TRIM(nom_produit)) = LOWER(%s)
            LIMIT 1
        """, (product_name,))

        existing_product = cursor.fetchone()

        if existing_product:
            return jsonify({
                "error": "Ce produit semble déjà exister dans le catalogue.",
                "existing_product": existing_product["nom_produit"],
                "existing_product_id": existing_product["produit_id"]
            }), 409

        cursor.execute("""
            SELECT candidate_id
            FROM product_candidates
            WHERE LOWER(TRIM(product_name)) = LOWER(%s)
            LIMIT 1
        """, (product_name,))

        if cursor.fetchone():
            return jsonify({
                "error": "Cette opportunité est déjà enregistrée."
            }), 409

        cursor.execute("""
            INSERT INTO product_candidates (
                product_name,
                brand,
                category,
                description,
                estimated_price,
                currency,
                source_url,
                market_evidence,
                opportunity_score,
                status
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 0, 'Pending')
        """, (
            product_name,
            brand,
            category,
            description,
            estimated_price,
            currency,
            source_url,
            market_evidence
        ))

        connection.commit()

        return jsonify({
            "success": True,
            "message": "Nouvelle opportunité enregistrée.",
            "candidate_id": cursor.lastrowid,
            "status": "Pending"
        }), 201

    except Exception:
        if connection is not None:
            connection.rollback()

        app.logger.exception("Erreur product candidates API")

        return jsonify({
            "error": "Impossible de traiter les opportunités produits."
        }), 500

    finally:
        if cursor is not None:
            cursor.close()

        if connection is not None:
            connection.close()


if __name__ == "__main__":
    app.run(debug=True, port=5000)
