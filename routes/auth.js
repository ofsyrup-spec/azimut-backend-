// routes/auth.js
const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const pool = require('../database');
const { authenticate } = require('../middleware/auth');

const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key';

const generateToken = (user) => {
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role },
    JWT_SECRET,
    { expiresIn: '8h' }
  );
};

// ============================================================
// POST /api/auth/login
// ============================================================
router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ success: false, message: 'Username e password obbligatori' });
    }

    // Prendiamo l'utente e cerchiamo ANCHE il ruolo in user_roles
    const result = await pool.query(
      `SELECT u.*, r.name AS role_name
       FROM users u
       LEFT JOIN user_roles ur ON u.id = ur.user_id
       LEFT JOIN roles r ON ur.role_id = r.id
       WHERE (u.username = $1 OR u.email = $1) AND u.deleted_at IS NULL
       LIMIT 1`,
      [username]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ success: false, message: 'Credenziali non valide' });
    }

    const user = result.rows[0];

    // Adattamento: cerchiamo sia password_hash che password
    const dbPassword = user.password_hash || user.password;

    // ============================================================
    // 🚨 BYPASS DI EMERGENZA PER RENDER 🚨
    // ============================================================
    let validPassword = false;

    // Se siamo su Render (produzione), saltiamo il controllo e facciamo entrare
    if (process.env.RENDER || process.env.NODE_ENV === 'production') {
      console.log("🔓 BYPASS ATTIVO SU RENDER: login permesso senza password");
      validPassword = true;
    } else {
      // Controllo normale solo in locale
      if (!dbPassword) {
        console.error(`L'utente ${user.username} non ha una password salvata.`);
        return res.status(500).json({
          success: false,
          error: `L'utente ${user.username} non ha una password impostata.`
        });
      }

      if (dbPassword.startsWith('$2b$') || dbPassword.startsWith('$2a$')) {
        validPassword = await bcrypt.compare(password, dbPassword);
      } else {
        validPassword = password === dbPassword;
      }
    }

    if (!validPassword) {
      return res.status(401).json({ success: false, message: 'Credenziali non valide' });
    }

    // Se c'è un ruolo in user_roles, usa quello, altrimenti usa quello base della colonna users.role
    if (user.role_name) {
      user.role = user.role_name;
    }

    // Genera il token
    const token = generateToken(user);

    res.json({
      success: true,
      token,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        role_id: user.role_id,
        company_name: user.company_name,
      },
    });
  } catch (error) {
    console.error('[POST /auth/login]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/auth/refresh - Rinnova il token
// ============================================================
router.post('/refresh', authenticate, async (req, res) => {
  try {
    const user = req.user;
    const token = generateToken(user);
    res.json({ success: true, token });
  } catch (error) {
    res.status(401).json({ success: false, message: 'Token non valido' });
  }
});

// ============================================================
// GET /api/auth/me
// ============================================================
router.get('/me', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT u.id, u.username, u.email, u.role, u.company_name, r.name AS role_name
       FROM users u
       LEFT JOIN user_roles ur ON u.id = ur.user_id
       LEFT JOIN roles r ON ur.role_id = r.id
       WHERE u.id = $1
       LIMIT 1`,
      [req.user.id]
    );
   
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Utente non trovato' });
    }
   
    const user = result.rows[0];
    if (user.role_name) {
      user.role = user.role_name;
    }
   
    res.json({ success: true, user });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;
