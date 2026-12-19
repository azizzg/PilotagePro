
require('dotenv').config();

const express = require('express');
const cors = require('cors');
const mysql = require('mysql2/promise');
const bcrypt = require('bcrypt');
const session = require('express-session');
const MySQLStoreFactory = require('express-mysql-session');
const crypto = require('node:crypto');
const nodemailer = require('nodemailer');

const app = express();
const PORT = Number(process.env.PORT || 3000);

if (!process.env.SESSION_SECRET) {
  throw new Error('SESSION_SECRET must be set in backend/.env');
}

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.AUTH_DB_NAME,
  waitForConnections: true,
  connectionLimit: 10
});

const MySQLStore = MySQLStoreFactory(session);

const sessionStore = new MySQLStore(
  {
    createDatabaseTable: true,
    clearExpired: true,
    checkExpirationInterval: 15 * 60 * 1000,
    expiration: 8 * 60 * 60 * 1000
  },
  pool
);

// Email configuration. Set these values in backend/.env.
const mailer = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 465),
  secure: process.env.SMTP_SECURE !== 'false',
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS
  }
});

app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:4200',
  credentials: true
}));

app.use(express.json({ limit: '20kb' }));

app.use(session({
  name: 'pilotagepro.sid',
  secret: process.env.SESSION_SECRET,
  store: sessionStore,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 8 * 60 * 60 * 1000
  }
}));

function requireAuth(req, res, next) {
  if (!req.session.user) {
    return res.status(401).json({
      message: 'Veuillez vous connecter.'
    });
  }

  next();
}

function requireAdmin(req, res, next) {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.status(403).json({
      message: 'Accès interdit.'
    });
  }

  next();
}
function requireDirector(req, res, next) {
  if (!req.session.user || req.session.user.role !== 'director') {
    return res.status(403).json({
      message: 'Accès réservé au directeur.'
    });
  }

  next();
}
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (
      !req.session.user ||
      !allowedRoles.includes(req.session.user.role)
    ) {
      return res.status(403).json({
        message: 'Accès interdit.'
      });
    }

    next();
  };
}
function publicUser(user) {
  return {
    id: user.id,
    fullName: user.full_name,
    email: user.email,
    role: user.role,
    storeId: user.store_id ?? null
  };
}

// --------------------------------------------------
// Health check
// --------------------------------------------------

app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');

    res.json({
      status: 'ok',
      database: 'connected'
    });
  } catch (error) {
    console.error('Database health check failed:', error.message);

    res.status(500).json({
      message: 'Database connection failed.'
    });
  }
});

/* --------------------------------------------------
   Activity logging
-------------------------------------------------- */

async function logActivity(req, {
  userId = null,
  email = null,
  role = null,
  action,
  details = null
}) {
  try {
    await pool.execute(
      `INSERT INTO activity_logs
       (user_id, email, role, action, details, ip_address)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        userId,
        email,
        role,
        action,
        details,
        req.ip || null
      ]
    );
  } catch (error) {
    // Logging errors must not break authentication.
    console.error('Activity logging failed:', error.message);
  }
}

// --------------------------------------------------
// Register
// --------------------------------------------------

app.post('/api/auth/register', async (req, res) => {
  try {
    const fullName = typeof req.body.fullName === 'string'
      ? req.body.fullName.trim()
      : '';

    const email = typeof req.body.email === 'string'
      ? req.body.email.trim().toLowerCase()
      : '';

    const password = typeof req.body.password === 'string'
      ? req.body.password
      : '';

    if (fullName.length < 2 || fullName.length > 100) {
      return res.status(400).json({
        message: 'Le nom doit contenir entre 2 et 100 caractères.'
      });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        email.length > 255) {
      return res.status(400).json({
        message: 'Adresse e-mail invalide.'
      });
    }

    if (password.length < 12 ||
        Buffer.byteLength(password, 'utf8') > 72) {
      return res.status(400).json({
        message:
          'Le mot de passe doit contenir au moins 12 caractères et respecter la limite bcrypt de 72 octets.'
      });
    }

    const [existing] = await pool.execute(
      'SELECT id FROM users WHERE email = ?',
      [email]
    );

    if (existing.length) {
      return res.status(409).json({
        message: 'Cette adresse e-mail est déjà utilisée.'
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const [result] = await pool.execute(
      `INSERT INTO users
       (full_name, email, password_hash, role)
       VALUES (?, ?, ?, ?)`,
      [fullName, email, passwordHash, 'user']
    );

    req.session.regenerate((err) => {
      if (err) {
        console.error('Session creation failed:', err);

        return res.status(500).json({
          message: 'Impossible de créer la session.'
        });
      }

      req.session.user = {
        id: result.insertId,
        full_name: fullName,
        email,
        role: 'user'
      };

      req.session.save((saveErr) => {
        if (saveErr) {
          console.error('Session save failed:', saveErr);

          return res.status(500).json({
            message: 'Impossible de sauvegarder la session.'
          });
        }
          logActivity(req, {
           userId: req.session.user.id,
           email: req.session.user.email,
           role: req.session.user.role,
           action: 'REGISTER',
           details: 'Création du compte et connexion automatique'
  });
        res.status(201).json({
          user: publicUser(req.session.user)
        });
      });
    });
  } catch (error) {
    console.error('Registration failed:', error.message);

    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({
        message: 'Cette adresse e-mail est déjà utilisée.'
      });
    }

    res.status(500).json({
      message: 'Erreur lors de la création du compte.'
    });
  }
});

// --------------------------------------------------
// Login
// --------------------------------------------------

app.post('/api/auth/login', async (req, res) => {
  try {
    const email = typeof req.body.email === 'string'
      ? req.body.email.trim().toLowerCase()
      : '';

    const password = typeof req.body.password === 'string'
      ? req.body.password
      : '';

    if (!email || !password) {
      return res.status(400).json({
        message: 'E-mail et mot de passe obligatoires.'
      });
    }

    
const [rows] = await pool.execute(
  `SELECT id, full_name, email, password_hash, role, is_active, store_id
   FROM users
   WHERE email = ?`,
  [email]
);


    const user = rows[0];

    
if (
  !user ||
  !user.is_active ||
  !(await bcrypt.compare(password, user.password_hash))
) {
  await logActivity(req, {
    userId: user ? user.id : null,
    email,
    role: user ? user.role : null,
    action: 'LOGIN_FAILED',
    details: 'Identifiants incorrects ou compte inactif'
  });

  return res.status(401).json({
    message: 'E-mail ou mot de passe incorrect.'
  });
}


    req.session.regenerate((err) => {
      if (err) {
        console.error('Session regeneration failed:', err);

        return res.status(500).json({
          message: 'Impossible de démarrer la session.'
        });
      }

      req.session.user = publicUser(user);

      req.session.save((saveErr) => {
        if (saveErr) {
          console.error('Session save failed:', saveErr);

          return res.status(500).json({
            message: 'Impossible de sauvegarder la session.'
          });
        }

        
        logActivity(req, {
          userId: user.id,
          email: user.email,
          role: user.role,
          action: 'LOGIN_SUCCESS',
          details: 'Connexion réussie'
        });

        res.json({
          user: req.session.user
        });

      });
    });
  } catch (error) {
    console.error('Login failed:', error.message);

    res.status(500).json({
      message: 'Erreur lors de la connexion.'
    });
  }
});

// --------------------------------------------------
// Current user
// --------------------------------------------------

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({
    user: req.session.user
  });
});


/* --------------------------------------------------
   Logout
-------------------------------------------------- */

app.post('/api/auth/logout', requireAuth, (req, res, next) => {
  const user = req.session.user;

  // Record the logout before destroying the session.
  logActivity(req, {
    userId: user.id,
    email: user.email,
    role: user.role,
    action: 'LOGOUT',
    details: 'Déconnexion réussie'
  });

  req.session.destroy((err) => {
    if (err) {
      return next(err);
    }

    res.clearCookie('pilotagepro.sid', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax'
    });

    res.status(200).json({
      message: 'Déconnexion réussie.'
    });
  });
});


// --------------------------------------------------
// Forgot password: send a reset link by email
// --------------------------------------------------

app.post('/api/auth/forgot-password', async (req, res) => {
  const genericMessage =
    'Si cette adresse correspond à un compte, un lien de réinitialisation sera envoyé.';

  let userId = null;

  try {
    const email = typeof req.body.email === 'string'
      ? req.body.email.trim().toLowerCase()
      : '';

    // Return the same message for invalid and unknown addresses.
    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      email.length > 255
    ) {
      return res.status(200).json({
        message: genericMessage
      });
    }

    const [users] = await pool.execute(
      `SELECT id, email
       FROM users
       WHERE email = ? AND is_active = TRUE
       LIMIT 1`,
      [email]
    );

    if (users.length === 0) {
      return res.status(200).json({
        message: genericMessage
      });
    }

    const user = users[0];
    userId = user.id;

    // Create a random token, but store only its SHA-256 hash.
    const rawToken = crypto.randomBytes(32).toString('hex');

    const tokenHash = crypto
      .createHash('sha256')
      .update(rawToken)
      .digest('hex');

    // Invalidate previous unused reset links for this user.
    await pool.execute(
      `UPDATE password_resets
       SET used_at = NOW()
       WHERE user_id = ? AND used_at IS NULL`,
      [user.id]
    );

    await pool.execute(
      `INSERT INTO password_resets
       (user_id, token_hash, expires_at)
       VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 15 MINUTE))`,
      [user.id, tokenHash]
    );

    const frontendUrl =
      (process.env.FRONTEND_URL || 'http://localhost:4200')
        .replace(/\/+$/, '');

    const resetUrl =
      `${frontendUrl}/reset-password?token=${rawToken}`;

    await mailer.sendMail({
      from: process.env.MAIL_FROM || process.env.SMTP_USER,
      to: user.email,
      subject: 'Réinitialisation de votre mot de passe BeeCoders',
      text:
        `Pour choisir un nouveau mot de passe, ouvrez ce lien :\n\n` +
        `${resetUrl}\n\n` +
        'Ce lien expire dans 15 minutes. ' +
        'Si vous n’avez pas demandé cette réinitialisation, ignorez ce message.',
      html: `
        <p>Vous avez demandé la réinitialisation de votre mot de passe BeeCoders.</p>
        <p>
          <a href="${resetUrl}">Choisir un nouveau mot de passe</a>
        </p>
        <p>Ce lien expire dans 15 minutes.</p>
        <p>Si vous n’avez pas demandé cette réinitialisation, ignorez cet e-mail.</p>
      `
    });

    return res.status(200).json({
      message: genericMessage
    });
  } catch (error) {
    console.error('Password reset request failed:', error.message);

    // If sending the email failed, invalidate the newly created link.
    if (userId !== null) {
      try {
        await pool.execute(
          `UPDATE password_resets
           SET used_at = NOW()
           WHERE user_id = ? AND used_at IS NULL`,
          [userId]
        );
      } catch (cleanupError) {
        console.error(
          'Could not invalidate reset token:',
          cleanupError.message
        );
      }
    }

    return res.status(500).json({
      message: 'Impossible de traiter la demande pour le moment.'
    });
  }
});

// --------------------------------------------------
// Reset password: validate token and save new password
// --------------------------------------------------

app.post('/api/auth/reset-password', async (req, res) => {
  const token = typeof req.body.token === 'string'
    ? req.body.token
    : '';

  const password = typeof req.body.password === 'string'
    ? req.body.password
    : '';

  if (!/^[a-f0-9]{64}$/.test(token)) {
    return res.status(400).json({
      message: 'Lien invalide ou expiré.'
    });
  }

  if (
    password.length < 12 ||
    Buffer.byteLength(password, 'utf8') > 72
  ) {
    return res.status(400).json({
      message:
        'Le mot de passe doit contenir au moins 12 caractères et respecter la limite bcrypt de 72 octets.'
    });
  }

  const tokenHash = crypto
    .createHash('sha256')
    .update(token)
    .digest('hex');

  let connection;

  try {
    connection = await pool.getConnection();

    await connection.beginTransaction();

    const [rows] = await connection.execute(
      `SELECT id, user_id
       FROM password_resets
       WHERE token_hash = ?
         AND used_at IS NULL
         AND expires_at > NOW()
       LIMIT 1
       FOR UPDATE`,
      [tokenHash]
    );

    if (rows.length === 0) {
      await connection.rollback();

      return res.status(400).json({
        message: 'Lien invalide ou expiré. Demandez un nouveau lien.'
      });
    }

    const reset = rows[0];
    const passwordHash = await bcrypt.hash(password, 12);

    await connection.execute(
      `UPDATE users
       SET password_hash = ?
       WHERE id = ?`,
      [passwordHash, reset.user_id]
    );

    // Mark all outstanding reset links for this account as used.
    await connection.execute(
      `UPDATE password_resets
       SET used_at = NOW()
       WHERE user_id = ? AND used_at IS NULL`,
      [reset.user_id]
    );

    await connection.commit();

    return res.json({
      message:
        'Mot de passe modifié. Vous pouvez maintenant vous connecter.'
    });
  } catch (error) {
    if (connection) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error('Transaction rollback failed:', rollbackError.message);
      }
    }

    console.error('Password reset failed:', error.message);

    return res.status(500).json({
      message: 'Impossible de modifier le mot de passe.'
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
});

/* --------------------------------------------------
   Admin: activity logs
-------------------------------------------------- */

app.get(
  '/api/admin/activity-logs',
  requireAuth,
  requireAdmin,
  async (req, res) => {
    try {
      const parsedLimit = Number.parseInt(req.query.limit, 10);
      const parsedOffset = Number.parseInt(req.query.offset, 10);

      const limit = Number.isInteger(parsedLimit)
        ? Math.min(Math.max(parsedLimit, 1), 200)
        : 50;

      const offset = Number.isInteger(parsedOffset)
        ? Math.max(parsedOffset, 0)
        : 0;

      const [logs] = await pool.execute(
        `SELECT
           id,
           user_id AS userId,
           email,
           role,
           action,
           details,
           ip_address AS ipAddress,
           created_at AS createdAt
         FROM activity_logs
         ORDER BY created_at DESC, id DESC
         LIMIT ? OFFSET ?`,
        [limit, offset]
      );

      const [countRows] = await pool.execute(
        'SELECT COUNT(*) AS total FROM activity_logs'
      );

      return res.json({
        logs,
        total: Number(countRows[0].total),
        limit,
        offset
      });
    } catch (error) {
      console.error('Activity logs retrieval failed:', error.message);

      return res.status(500).json({
        message: 'Impossible de charger l’historique des activités.'
      });
    }
  }
);

// --------------------------------------------------
// Admin: list users
// --------------------------------------------------

app.get('/api/admin/users', requireAuth, requireAdmin, async (req, res) => {
  try {
    const [users] = await pool.execute(
      `SELECT
         id,
         full_name AS fullName,
         email,
         role,
         is_active AS isActive,
         created_at AS createdAt
       FROM users
       ORDER BY id DESC`
    );

    res.json({
      users
    });
  } catch (error) {
    console.error('User listing failed:', error.message);

    res.status(500).json({
      message: 'Impossible de charger les utilisateurs.'
    });
  }
});

app.get(
  '/api/admin/home-stats',
  requireAuth,
  requireAdmin,
  async (req, res) => {
    try {
      // Count users and managers in the authentication database.
      const [userCounts] = await pool.execute(`
        SELECT
          COUNT(*) AS totalUsers,
          COALESCE(SUM(role = 'manager'), 0) AS totalManagers
        FROM users
      `);

      const secret = process.env.FLASK_INTERNAL_SECRET;

      if (!secret) {
        return res.status(500).json({
          message: 'Configuration de sécurité manquante.'
        });
      }

      // Reuse the existing Flask API to retrieve DW data.
      const headers = {
        'X-Internal-Secret': secret,
        'X-User-Role': 'admin'
      };

      const endpoints = [
        'http://127.0.0.1:5000/api/stores',
        'http://127.0.0.1:5000/api/catalogue-produits',
        'http://127.0.0.1:5000/api/clients'
      ];

      const responses = await Promise.all(
        endpoints.map(url =>
          fetch(url, { method: 'GET', headers })
        )
      );

      for (const response of responses) {
        if (!response.ok) {
          console.error(
            'Flask statistics request failed:',
            response.status
          );

          return res.status(502).json({
            message: 'Impossible de récupérer les statistiques du data warehouse.'
          });
        }
      }

      const [storesData, productsData, clientsData] =
        await Promise.all(responses.map(response => response.json()));

      // Accept either a direct array or an array inside a named property.
      function countItems(data, possibleKeys) {
        if (Array.isArray(data)) {
          return data.length;
        }

        if (!data || typeof data !== 'object') {
          return 0;
        }

        for (const key of possibleKeys) {
          if (Array.isArray(data[key])) {
            return data[key].length;
          }
        }

        return null;
      }

      const totalStores = countItems(storesData, [
        'stores', 'magasins'
      ]);

      const totalProducts = countItems(productsData, [
        'products', 'produits', 'catalogue', 'items'
      ]);

      const totalClients = countItems(clientsData, [
        'clients', 'customers'
      ]);

      if (
        totalStores === null ||
        totalProducts === null ||
        totalClients === null
      ) {
        console.error('Unexpected Flask response format for home statistics.');

        return res.status(502).json({
          message: 'Format des données statistiques inattendu.'
        });
      }

      return res.json({
        totalUsers: Number(userCounts[0].totalUsers),
        totalManagers: Number(userCounts[0].totalManagers),
        totalStores,
        totalProducts,
        totalClients
      });
    } catch (error) {
      console.error('Home statistics error:', error);

      return res.status(500).json({
        message: 'Impossible de charger les statistiques.'
      });
    }
  }
);

app.post('/api/admin/managers', requireAuth, requireAdmin, async (req, res) => {
  try {
    const fullName = String(req.body.fullName || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const storeId = Number(req.body.storeId);

    if (!fullName || !email || !password || !Number.isInteger(storeId)) {
      return res.status(400).json({
        message: 'Nom, email, mot de passe et magasin sont obligatoires.'
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        message: 'Le mot de passe doit contenir au moins 8 caractères.'
      });
    }

    if (storeId < 1 || storeId > 10) {
      return res.status(400).json({
        message: 'Le magasin doit avoir un ID compris entre 1 et 10.'
      });
    }

    const [existing] = await pool.execute(
      'SELECT id FROM users WHERE email = ?',
      [email]
    );

    if (existing.length > 0) {
      return res.status(409).json({
        message: 'Cette adresse email existe déjà.'
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const [result] = await pool.execute(
      `INSERT INTO users
       (full_name, email, password_hash, role, is_active, store_id)
       VALUES (?, ?, ?, 'manager', 1, ?)`,
      [fullName, email, passwordHash, storeId]
    );

    return res.status(201).json({
      message: 'Compte manager créé avec succès.',
      manager: {
        id: result.insertId,
        fullName,
        email,
        role: 'manager',
        storeId
      }
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({
        message: 'Cette adresse email existe déjà.'
      });
    }

    console.error('Create manager error:', error);

    return res.status(500).json({
      message: 'Impossible de créer le compte manager.'
    });
  }
});

app.get('/api/clients', requireAuth, async (req, res) => {
  try {
    const user = req.session.user;

    if (!['admin', 'manager', 'user' , 'director'].includes(user.role)) {
      return res.status(403).json({
        error: 'Accès non autorisé.'
      });
    }

    if (
      user.role === 'manager' &&
      (!Number.isInteger(Number(user.storeId)) ||
        Number(user.storeId) < 1 ||
        Number(user.storeId) > 10)
    ) {
      return res.status(403).json({
        error: 'Aucun magasin valide attribué à ce manager.'
      });
    }

    const headers = {
      'X-Internal-Secret': process.env.FLASK_INTERNAL_SECRET,
      'X-User-Role': user.role
    };

    if (user.role === 'manager') {
      headers['X-Store-Id'] = String(user.storeId);
    }

    const response = await fetch('http://127.0.0.1:5000/api/clients', {
      method: 'GET',
      headers
    });

    const data = await response.json();

    return res.status(response.status).json(data);
  } catch (error) {
    console.error('Erreur GET /api/clients:', error);

    return res.status(500).json({
      error: 'Impossible de récupérer les clients.'
    });
  }
});



app.post('/api/forecast', requireAuth, async (req, res) => {
  try {
    const user = req.session.user;
    const secret = process.env.FLASK_INTERNAL_SECRET;

    if (!secret) {
      return res.status(500).json({
        error: 'Configuration de sécurité manquante.'
      });
    }

    if (!['admin', 'manager' , 'director'].includes(user.role)) {
      return res.status(403).json({
        error: 'Accès réservé aux administrateurs et responsables de magasin.'
      });
    }

    if (
      user.role === 'manager' &&
      (!Number.isInteger(Number(user.storeId)) ||
        Number(user.storeId) < 1 ||
        Number(user.storeId) > 10)
    ) {
      return res.status(403).json({
        error: 'Aucun magasin valide associé à ce compte.'
      });
    }

    const flaskResponse = await fetch(
      'http://127.0.0.1:5000/api/forecast',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Secret': secret,
          'X-User-Role': user.role,
          'X-Store-Id': user.storeId == null
            ? ''
            : String(user.storeId)
        },
        body: JSON.stringify(req.body)
      }
    );

    const data = await flaskResponse.json();
    return res.status(flaskResponse.status).json(data);

  } catch (error) {
    console.error('Forecast proxy error:', error);
    return res.status(502).json({
      error: 'Le service de prévision est temporairement indisponible.'
    });
  }
});


    
app.post('/api/chatbot-ai', requireAuth, async (req, res) => {
  try {
    const user = req.session.user;
    const secret = process.env.FLASK_INTERNAL_SECRET;

    if (!secret) {
      return res.status(500).json({
        error: 'Configuration de sécurité manquante.'
      });
    }

    if (!['admin', 'manager', 'user', 'director'].includes(user.role)) {
      return res.status(403).json({
        error: 'Rôle non autorisé.'
      });
    }

    if (
      user.role === 'manager' &&
      (
        !Number.isInteger(Number(user.storeId)) ||
        Number(user.storeId) < 1 ||
        Number(user.storeId) > 10
      )
    ) {
      return res.status(403).json({
        error: 'Aucun magasin valide associé à ce compte.'
      });
    }

    const flaskResponse = await fetch(
      'http://127.0.0.1:5000/api/chatbot-ai',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Secret': secret,
          'X-User-Role': user.role,
          'X-Store-Id': user.storeId == null
            ? ''
            : String(user.storeId)
        },
        body: JSON.stringify({
          message: req.body?.message
        })
      }
    );

    const data = await flaskResponse.json();

     if (!flaskResponse.ok) {
      return res.status(flaskResponse.status).json({
            answer: data.answer ||
            data.error ||
            "Désolé, vous n'êtes pas autorisé à consulter ces données."
  });
}

return res.json(data);

  } catch (error) {
    console.error('Chatbot AI proxy error:', error);
    return res.status(502).json({
      error: 'Le service Chatbot AI est temporairement indisponible.'
    });
  }
});


app.get('/api/catalogue-produits', requireAuth, async (req, res) => {
  try {
    const user = req.session.user;
    const secret = process.env.FLASK_INTERNAL_SECRET;

    if (!secret) {
      return res.status(500).json({
        error: 'Configuration de sécurité manquante.'
      });
    }

    if (!['admin', 'manager', 'user', 'director'].includes(user.role)) {
      return res.status(403).json({
        error: 'Rôle non autorisé.'
      });
    }

    if (
      user.role === 'manager' &&
      (
        !Number.isInteger(Number(user.storeId)) ||
        Number(user.storeId) < 1 ||
        Number(user.storeId) > 10
      )
    ) {
      return res.status(403).json({
        error: 'Aucun magasin valide associé à ce compte.'
      });
    }

    const flaskResponse = await fetch(
      'http://127.0.0.1:5000/api/catalogue-produits',
      {
        method: 'GET',
        headers: {
          'X-Internal-Secret': secret,
          'X-User-Role': user.role,
          'X-Store-Id': user.storeId == null
            ? ''
            : String(user.storeId)
        }
      }
    );

    const data = await flaskResponse.json();

    return res.status(flaskResponse.status).json(data);

  } catch (error) {
    console.error('Catalogue produits proxy error:', error);

    return res.status(502).json({
      error: 'Le catalogue des produits est temporairement indisponible.'
    });
  }
});
app.get('/api/sales-filter-options', requireAuth, async (req, res) => {
  try {
    const user = req.session.user;
    const secret = process.env.FLASK_INTERNAL_SECRET;

    if (!secret) {
      return res.status(500).json({
        error: 'Configuration de sécurité manquante.'
      });
    }

    if (!['admin', 'manager', 'director'].includes(user.role)) {
      return res.status(403).json({
        error: 'Rôle non autorisé.'
      });
    }

    if (
      user.role === 'manager' &&
      (
        !Number.isInteger(Number(user.storeId)) ||
        Number(user.storeId) < 1 ||
        Number(user.storeId) > 10
      )
    ) {
      return res.status(403).json({
        error: 'Aucun magasin valide associé à ce compte.'
      });
    }

    const flaskResponse = await fetch(
      'http://127.0.0.1:5000/api/sales-filter-options',
      {
        method: 'GET',
        headers: {
          'X-Internal-Secret': secret,
          'X-User-Role': user.role,
          'X-Store-Id': user.storeId == null
            ? ''
            : String(user.storeId)
        }
      }
    );

    const data = await flaskResponse.json();
    return res.status(flaskResponse.status).json(data);

  } catch (error) {
    console.error('Sales filter options proxy error:', error);

    return res.status(502).json({
      error: 'Les filtres des ventes sont temporairement indisponibles.'
    });
  }
});

 // --------------------------------------------------
 // Admin: new product opportunities
 // --------------------------------------------------

app.get(
  '/api/admin/product-candidates',
  requireAuth,
  requireDirector,
  async (req, res) => {
    try {
      const secret = process.env.FLASK_INTERNAL_SECRET;

      if (!secret) {
        return res.status(500).json({
          error: 'Configuration de sécurité manquante.'
        });
      }

      const flaskResponse = await fetch(
        'http://127.0.0.1:5000/api/product-candidates',
        {
          method: 'GET',
          headers: {
            'X-Internal-Secret': secret,
            'X-User-Role': req.session.user.role
          }
        }
      );

      const data = await flaskResponse.json();
      return res.status(flaskResponse.status).json(data);

    } catch (error) {
      console.error('Product candidates GET proxy error:', error);

      return res.status(502).json({
        error: 'Impossible de récupérer les opportunités produits.'
      });
    }
  }
);

app.post(
  '/api/admin/product-candidates',
  requireAuth,
  requireDirector,
  async (req, res) => {
    try {
      const secret = process.env.FLASK_INTERNAL_SECRET;

      if (!secret) {
        return res.status(500).json({
          error: 'Configuration de sécurité manquante.'
        });
      }

      const flaskResponse = await fetch(
        'http://127.0.0.1:5000/api/product-candidates',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Internal-Secret': secret,
            'X-User-Role': req.session.user.role
          },
          body: JSON.stringify(req.body)
        }
      );

      const data = await flaskResponse.json();
      return res.status(flaskResponse.status).json(data);

    } catch (error) {
      console.error('Product candidates POST proxy error:', error);

      return res.status(502).json({
        error: 'Impossible d’enregistrer cette opportunité produit.'
      });
    }
  }
);

app.patch(
  '/api/admin/product-candidates',
  requireAuth,
  requireDirector,
  async (req, res) => {
    try {
      const secret = process.env.FLASK_INTERNAL_SECRET;

      if (!secret) {
        return res.status(500).json({
          error: 'Configuration de sécurité manquante.'
        });
      }

      const flaskResponse = await fetch(
        'http://127.0.0.1:5000/api/product-candidates',
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'X-Internal-Secret': secret,
            'X-User-Role': req.session.user.role
          },
          body: JSON.stringify(req.body)
        }
      );

      const data = await flaskResponse.json();
      return res.status(flaskResponse.status).json(data);

    } catch (error) {
      console.error('Product candidates PATCH proxy error:', error);

      return res.status(502).json({
        error: 'Impossible de mettre à jour le statut du produit.'
      });
    }
  }
);

/* =========================================
   MESSAGING: AUTHORIZATION MIDDLEWARE
========================================= */

async function requireMessagingUser(req, res, next) {
  try {
    const sessionUser = req.session.user;

    if (!sessionUser || !sessionUser.id) {
      return res.status(401).json({
        message: 'Veuillez vous connecter.'
      });
    }

    // Check the current database account, not only
    // the potentially outdated session role.
    const [rows] = await pool.execute(
      `SELECT id, full_name, role, is_active
       FROM users
       WHERE id = ?`,
      [sessionUser.id]
    );

    const user = rows[0];

    if (!user || !user.is_active) {
      return res.status(403).json({
        message: 'Compte inactif ou introuvable.'
      });
    }

    // Only admins and managers use messaging for now.
    if (!['admin', 'manager', 'director'].includes(user.role)) {
      return res.status(403).json({
        message: 'Accès à la messagerie non autorisé.'
      });
    }

    req.messagingUser = user;
    next();
  } catch (error) {
    console.error('Messaging authorization failed:', error);

    return res.status(500).json({
      message: 'Erreur de vérification du compte.'
    });
  }
}


/* =========================================
   MESSAGING: LIST CONVERSATIONS
========================================= */

app.get(
  '/api/messages/conversations',
  requireAuth,
  requireMessagingUser,
  async (req, res) => {
    try {
      const userId = req.messagingUser.id;

      const [rows] = await pool.execute(
        `SELECT
           c.id AS conversation_id,
           other.id AS other_user_id,
           other.full_name AS other_user_name,
           other.role AS other_user_role,
           c.last_message_at,
           latest.body AS last_message,

           (
             SELECT COUNT(*)
             FROM messages unread
             WHERE unread.conversation_id = c.id
               AND unread.sender_id <> ?
               AND (
                 cp.last_read_at IS NULL
                 OR unread.created_at > cp.last_read_at
               )
           ) AS unread_count

         FROM conversation_participants cp

         JOIN conversations c
           ON c.id = cp.conversation_id

         JOIN conversation_participants other_cp
           ON other_cp.conversation_id = c.id
          AND other_cp.user_id <> cp.user_id

         JOIN users other
           ON other.id = other_cp.user_id
          AND other.is_active = 1

         LEFT JOIN messages latest
           ON latest.id = (
             SELECT MAX(m.id)
             FROM messages m
             WHERE m.conversation_id = c.id
           )

         WHERE cp.user_id = ?

         ORDER BY
           COALESCE(c.last_message_at, c.created_at) DESC`,
        [userId, userId]
      );

      return res.json({ conversations: rows });
    } catch (error) {
      console.error('List conversations failed:', error);

      return res.status(500).json({
        message: 'Impossible de charger les conversations.'
      });
    }
  }
);


/* =========================================
   MESSAGING: START OR REUSE A DIRECT CHAT
========================================= */

app.post(
  '/api/messages/conversations',
  requireAuth,
  requireMessagingUser,
  async (req, res) => {
    let connection;

    try {
      const currentUserId = req.messagingUser.id;
      const recipientId = Number(req.body?.recipientId);

      if (
        !Number.isSafeInteger(recipientId) ||
        recipientId < 1 ||
        recipientId === currentUserId
      ) {
        return res.status(400).json({
          message: 'Destinataire invalide.'
        });
      }

      const [recipientRows] = await pool.execute(
        `SELECT id, role
         FROM users
         WHERE id = ?
           AND is_active = 1`,
        [recipientId]
      );

      const recipient = recipientRows[0];

      if (
        !recipient ||
        !['admin', 'manager', 'director'].includes(recipient.role)
      ) {
        return res.status(404).json({
          message: 'Destinataire introuvable.'
        });
      }

      connection = await pool.getConnection();
      await connection.beginTransaction();

      // Reuse an existing direct conversation if one exists.
      const [existing] = await connection.execute(
        `SELECT c.id
         FROM conversations c
         JOIN conversation_participants p1
           ON p1.conversation_id = c.id
          AND p1.user_id = ?
         JOIN conversation_participants p2
           ON p2.conversation_id = c.id
          AND p2.user_id = ?
         WHERE (
           SELECT COUNT(*)
           FROM conversation_participants pc
           WHERE pc.conversation_id = c.id
         ) = 2
         LIMIT 1`,
        [currentUserId, recipientId]
      );

      let conversationId;
      let created = false;

      if (existing.length > 0) {
        conversationId = existing[0].id;
      } else {
        const [result] = await connection.execute(
          `INSERT INTO conversations (created_by)
           VALUES (?)`,
          [currentUserId]
        );

        conversationId = result.insertId;

        await connection.execute(
          `INSERT INTO conversation_participants
             (conversation_id, user_id)
           VALUES (?, ?), (?, ?)`,
          [
            conversationId,
            currentUserId,
            conversationId,
            recipientId
          ]
        );

        created = true;
      }

      await connection.commit();

      return res.status(created ? 201 : 200).json({
        conversationId,
        created
      });
    } catch (error) {
      if (connection) {
        await connection.rollback();
      }

      console.error('Create conversation failed:', error);

      return res.status(500).json({
        message: 'Impossible de créer la conversation.'
      });
    } finally {
      if (connection) {
        connection.release();
      }
    }
  }
);


/* =========================================
   MESSAGING: READ A CONVERSATION
========================================= */

app.get(
  '/api/messages/conversations/:id',
  requireAuth,
  requireMessagingUser,
  async (req, res) => {
    try {
      const userId = req.messagingUser.id;
      const conversationId = Number(req.params.id);

      if (
        !Number.isSafeInteger(conversationId) ||
        conversationId < 1
      ) {
        return res.status(400).json({
          message: 'Conversation invalide.'
        });
      }

      // Verify membership before reading or marking messages read.
      const [membership] = await pool.execute(
        `SELECT conversation_id
         FROM conversation_participants
         WHERE conversation_id = ?
           AND user_id = ?`,
        [conversationId, userId]
      );

      if (membership.length === 0) {
        return res.status(404).json({
          message: 'Conversation introuvable.'
        });
      }

      await pool.execute(
        `UPDATE conversation_participants
         SET last_read_at = CURRENT_TIMESTAMP
         WHERE conversation_id = ?
           AND user_id = ?`,
        [conversationId, userId]
      );

      const [messages] = await pool.execute(
        `SELECT
           m.id,
           m.sender_id,
           u.full_name AS sender_name,
           m.body,
           m.context,
           m.created_at
         FROM messages m
         JOIN users u ON u.id = m.sender_id
         WHERE m.conversation_id = ?
         ORDER BY m.id ASC
         LIMIT 200`,
        [conversationId]
      );

      const parsedMessages = messages.map(message => {
  let context = null;

  if (message.context) {
    try {
      context = JSON.parse(message.context);
    } catch {
      context = null;
    }
  }

  return {
    ...message,
    context
  };
});

return res.json({ messages: parsedMessages });
    } catch (error) {
      console.error('Read conversation failed:', error);

      return res.status(500).json({
        message: 'Impossible de charger les messages.'
      });
    }
  }
);


/* =========================================
   MESSAGING: SEND A MESSAGE
========================================= */

app.post(
  '/api/messages/conversations/:id/messages',
  requireAuth,
  requireMessagingUser,
  async (req, res) => {
    try {
      const userId = req.messagingUser.id;
      const conversationId = Number(req.params.id);
      const body = typeof req.body?.body === 'string'
        ? req.body.body.trim()
        : '';
        let contextJson = null;

if (req.body?.context !== undefined &&
    req.body?.context !== null) {
  const context = req.body.context;

  if (
    typeof context !== 'object' ||
    Array.isArray(context)
  ) {
    return res.status(400).json({
      message: 'Contexte invalide.'
    });
  }

  try {
    contextJson = JSON.stringify(context);

    if (contextJson.length > 10000) {
      return res.status(400).json({
        message: 'Le contexte est trop volumineux.'
      });
    }
  } catch {
    return res.status(400).json({
      message: 'Contexte invalide.'
    });
  }
}

      if (
        !Number.isSafeInteger(conversationId) ||
        conversationId < 1
      ) {
        return res.status(400).json({
          message: 'Conversation invalide.'
        });
      }

      if (!body || body.length > 2000) {
        return res.status(400).json({
          message: 'Le message doit contenir entre 1 et 2000 caractères.'
        });
      }

      const [membership] = await pool.execute(
        `SELECT conversation_id
         FROM conversation_participants
         WHERE conversation_id = ?
           AND user_id = ?`,
        [conversationId, userId]
      );

      if (membership.length === 0) {
        return res.status(404).json({
          message: 'Conversation introuvable.'
        });
      }

      const [result] = await pool.execute(
      `INSERT INTO messages
      (conversation_id, sender_id, body, context)
      VALUES (?, ?, ?, ?)`,
      [conversationId, userId, body, contextJson]
);

      await pool.execute(
        `UPDATE conversations
         SET last_message_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [conversationId]
      );

      return res.status(201).json({
        message: 'Message envoyé.',
        messageId: result.insertId
      });
    } catch (error) {
      console.error('Send message failed:', error);

      return res.status(500).json({
        message: 'Impossible d’envoyer le message.'
      });
    }
  }
);

/* =========================================
   MESSAGING: LIST CONTACTS
========================================= */

app.get(
  '/api/messages/contacts',
  requireAuth,
  requireMessagingUser,
  async (req, res) => {
    try {
      const currentUserId = req.messagingUser.id;

      const [contacts] = await pool.execute(
        `SELECT id, full_name, role
         FROM users
         WHERE is_active = 1
           AND role IN ('admin', 'manager', 'director')
           AND id <> ?
         ORDER BY
           CASE WHEN role = 'admin' THEN 0 ELSE 1 END,
           full_name ASC`,
        [currentUserId]
      );

      return res.json({ contacts });
    } catch (error) {
      console.error('Messaging contacts failed:', error);

      return res.status(500).json({
        message: 'Impossible de charger les contacts.'
      });
    }
  }
);


app.get(
  '/api/messages/store-manager',
  requireAuth,
  requireMessagingUser,
  async (req, res) => {
    try {
      if (req.messagingUser.role !== 'admin') {
        return res.status(403).json({
          message: 'Accès réservé aux administrateurs.'
        });
      }

      const storeName =
        typeof req.query.storeName === 'string'
          ? req.query.storeName.trim()
          : '';

      if (!storeName) {
        return res.status(400).json({
          message: 'Le nom du magasin est obligatoire.'
        });
      }

      const [rows] = await pool.execute(
        `SELECT
           u.id,
           u.full_name,
           u.role
         FROM pilotagepro_auth.users AS u
         INNER JOIN dw_pfe.dim_magasin AS m
           ON m.id = u.store_id
         WHERE m.Nom_Magasin = ?
           AND u.role = 'manager'
           AND u.is_active = 1
         LIMIT 1`,
        [storeName]
      );

      if (rows.length === 0) {
        return res.status(404).json({
          message:
            'Aucun responsable actif n’est associé à ce magasin.'
        });
      }

      return res.json({ manager: rows[0] });
    } catch (error) {
      console.error('Store manager lookup failed:', error);

      return res.status(500).json({
        message: 'Impossible de trouver le responsable du magasin.'
      });
    }
  }
);


// Separate route: load all stores and their managers
app.get(
  '/api/admin/store-managers',
  requireAuth,
  requireMessagingUser,
  async (req, res) => {
    try {
      if (req.messagingUser.role !== 'admin') {
        return res.status(403).json({
          message: 'Accès réservé aux administrateurs.'
        });
      }

      const [stores] = await pool.execute(`
        SELECT
          m.id AS storeId,
          m.Nom_Magasin AS storeName,
          u.id AS managerId,
          u.full_name AS managerName
        FROM dw_pfe.dim_magasin AS m
        LEFT JOIN pilotagepro_auth.users AS u
          ON u.store_id = m.id
          AND u.role = 'manager'
          AND u.is_active = 1
        ORDER BY m.id ASC
      `);

      return res.json({ stores });
    } catch (error) {
      console.error('Failed to load store managers:', error);

      return res.status(500).json({
        message: 'Impossible de charger les magasins et leurs responsables.'
      });
    }
  }
);

// --------------------------------------------------
// Error handler
// --------------------------------------------------

app.use((err, req, res, next) => {
  console.error('API error:', err.message);

  if (res.headersSent) {
    return next(err);
  }

  res.status(500).json({
    message: 'Erreur interne du serveur.'
  });
});

// --------------------------------------------------
// Start server
// --------------------------------------------------

app.get('/api/stores', requireAuth, async (req, res) => {
  try {
    const response = await fetch('http://127.0.0.1:5000/api/stores', {
  method: 'GET',
  headers: {
    'X-Internal-Secret': process.env.FLASK_INTERNAL_SECRET || '',
    'X-User-Role': req.session.user.role
  }
});

    if (!response.ok) {
      return res.status(502).json({
        error: 'Impossible de récupérer les magasins depuis Flask.'
      });
    }

    const data = await response.json();
    let stores = data.stores || [];

    // Un manager ne doit voir que son magasin attribué.
    if (req.session.user.role === 'manager') {
      const storeNames = {
        1: 'TechStore',
        2: 'Maison Plus',
        3: 'Mode Avenue',
        4: 'ElectroCity',
        5: 'Univers Maison',
        6: 'Côté Déco',
        7: 'SportZone',
        8: 'Le Marché',
        9: 'SuperPrix',
        10: 'Mobilia'
      };

      const assignedStore = storeNames[req.session.user.storeId];

      if (!assignedStore) {
        return res.status(403).json({
          error: 'Aucun magasin attribué à ce manager.'
        });
      }

      stores = stores.filter(
        name => name.trim() === assignedStore
      );
    }

    return res.json({ stores });
  } catch (error) {
    console.error('Erreur GET /api/stores:', error);
    return res.status(500).json({
      error: 'Erreur lors du chargement des magasins.'
    });
  }
});

async function start() {
  await pool.query('SELECT 1');

  app.listen(PORT, () => {
    console.log(`PilotagePro API listening on http://localhost:${PORT}`);
  });
}

start().catch((error) => {
  console.error('Could not start API:', error.message);
  process.exit(1);
});
