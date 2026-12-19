# PilotagePro — Analyse et prévision des ventes

Projet de fin d'études (ESPRIT, option ERP-BI), réalisé chez **Bee Coders** en 2026 et soutenu avec la **mention Très bien**.

PilotagePro est une plateforme décisionnelle pour un réseau de 10 magasins. Elle réunit un entrepôt de données, des tableaux de bord, des modèles de prévision des ventes et une application web avec un assistant basé sur un LLM local.

## Aperçu

| Tableau de bord des ventes | Prévisions des ventes |
|---|---|
| ![Tableau de bord des ventes](docs/app-dashboard-ventes.jpg) | ![Prévisions des ventes](docs/app-previsions.jpg) |
| **Carte des magasins** | **Assistant commercial IA** (accès limité au magasin de l'utilisateur) |
| ![Carte des magasins](docs/app-carte-magasins.jpg) | ![Assistant IA](docs/app-assistant-ia.jpg) |

## Fonctionnalités

- Tableaux de bord des ventes, clients, produits et magasins (graphiques Chart.js, carte Leaflet)
- Prévisions des ventes hebdomadaires et mensuelles (SARIMA, régression linéaire, Ridge, Random Forest, Gradient Boosting) avec évaluation des modèles
- Assistant commercial en langage naturel (Ollama, modèle `qwen2.5:3b`) qui interroge le data warehouse
- Gestion des utilisateurs par rôle (direction, managers de magasin, administrateur), journal d'activité, messagerie
- Authentification sécurisée : sessions, mots de passe hachés (bcrypt), réinitialisation par e-mail

## Architecture

```
Sources (Excel)  →  ETL Talend  →  Data warehouse en étoile (MySQL/MariaDB)
                                          │
                     ┌────────────────────┼────────────────────┐
                     ▼                    ▼                    ▼
               Power BI          API Flask (Python)     API Node.js / Express
                               prévisions, chatbot     authentification, admin
                                          └─────────┬──────────┘
                                                    ▼
                                         Frontend Angular 19
```

![Architecture globale](docs/architecture.png)

### Chargement des données avec Talend

![Jobs Talend](docs/talend-etl.png)

### Résultats des prévisions

Le meilleur modèle est choisi par magasin et par indicateur selon la MAE et la RMSE.

![Résultats des prévisions mensuelles](docs/previsions-mensuelles.png)

### Cas d'utilisation

![Diagramme de cas d'utilisation](docs/cas-utilisation.png)

## Technologies

| Couche | Outils |
|---|---|
| Données | MySQL / MariaDB, modèle en étoile (Kimball), Talend |
| Analyse et ML | Python, Pandas, scikit-learn, statsmodels (SARIMAX) |
| Backend | Flask, Node.js, Express, bcrypt, Nodemailer |
| Frontend | Angular 19, TypeScript, Chart.js, Leaflet |
| IA | Ollama (LLM local) |
| Reporting | Power BI |

## Structure

```
backend/
  app.py            API Flask : prévisions, clients, catalogue, chatbot
  server.js         API Express : authentification, utilisateurs, administration
  create-admin.js   Création du compte administrateur
notebooks/
  machine_learning.ipynb   Comparaison des modèles de prévision
src/app/            Application Angular (pages, guards, services)
```

## Lancer le projet

Prérequis : Node.js 20+, Python 3.10+, MySQL ou MariaDB, et Ollama pour l'assistant.

```bash
# 1. Frontend
npm install
npm start                      # http://localhost:4200

# 2. API Node.js
cd backend
cp .env.example .env           # puis remplir les valeurs
npm install
node create-admin.js
npm start

# 3. API Flask
pip install -r requirements.txt
python app.py                  # http://localhost:5000

# 4. Assistant (optionnel)
ollama pull qwen2.5:3b
```

Les données réelles de l'entreprise ne sont pas publiées dans ce dépôt.

## Auteur

**Taher Aziz Zgolli** — Ingénieur BI & Data (ESPRIT 2026)
[LinkedIn](https://www.linkedin.com/in/taheraziz-zgolli)
