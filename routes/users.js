// routes/users.js
const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

const generatePassword = () => {
  return String(Math.floor(10000 + Math.random() * 90000));
};

const toNull = (v) => {
  if (v === undefined || v === null) return null;
  if (typeof v === 'string' && v.trim() === '') return null;
  return v;
};

const generatePlaceholderEmail = (username) => {
  return `${username.replace(/[^a-z0-9]/gi, '.').toLowerCase()}@no-email.local`;
};

// ============================================================
// GET /api/users/roles - Lista di tutti i ruoli disponibili
// ============================================================
router.get('/roles', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM roles ORDER BY name');
    res.json({ success: true, roles: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/users/roles - Crea un nuovo ruolo
// ============================================================
router.post('/roles', authenticate, isAdmin, async (req, res) => {
  try {
    const { name, description } = req.body;
    if (!name || name.trim() === '') {
      return res.status(400).json({ success: false, message: 'Nome ruolo obbligatorio' });
    }

    const result = await pool.query(
      'INSERT INTO roles (name, description) VALUES ($1, $2) RETURNING *',
      [name.trim().toLowerCase(), toNull(description)]
    );

    res.json({ success: true, message: 'Ruolo creato', role: result.rows[0] });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(400).json({ success: false, message: 'Questo ruolo esiste già' });
    }
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/users - Lista utenti con i loro ruoli
// ============================================================
router.get('/', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT 
        u.id, u.email, u.username, u.name, u.surname, u.company_name,
        u.phone, u.is_active, u.password_plain,
        u.created_at, u.updated_at,
        COALESCE(
          json_agg(
            json_build_object('id', r.id, 'name', r.name)
          ) FILTER (WHERE r.id IS NOT NULL), 
          '[]'
        ) AS roles
      FROM users u
      LEFT JOIN user_roles ur ON u.id = ur.user_id
      LEFT JOIN roles r ON ur.role_id = r.id
      WHERE u.deleted_at IS NULL
      GROUP BY u.id
      ORDER BY u.username
    `);

    const users = result.rows.map(u => ({
      ...u,
      role_names: u.roles.map(r => r.name)
    }));

    res.json({ success: true, users });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/users/:id
// ============================================================
router.get('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(`
      SELECT 
        u.id, u.email, u.username, u.name, u.surname, u.company_name,
        u.phone, u.is_active, u.password_plain, u.created_at,
        COALESCE(
          json_agg(json_build_object('id', r.id, 'name', r.name)) FILTER (WHERE r.id IS NOT NULL), 
          '[]'
        ) AS roles
      FROM users u
      LEFT JOIN user_roles ur ON u.id = ur.user_id
      LEFT JOIN roles r ON ur.role_id = r.id
      WHERE u.id = $1
      GROUP BY u.id
    `, [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Utente non trovato' });
    }

    res.json({ success: true, user: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/users - Crea utente con ruoli multipli
// ============================================================
router.post('/', authenticate, isAdmin, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    
    const { email, username, name, surname, role_ids, phone } = req.body;

    if (!username || username.trim() === '') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Username obbligatorio' });
    }

    if (!role_ids || !Array.isArray(role_ids) || role_ids.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Seleziona almeno un ruolo' });
    }

    const userCheck = await client.query(
      'SELECT id FROM users WHERE LOWER(username) = LOWER($1)',
      [username.trim()]
    );
    if (userCheck.rowCount > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Username già esistente' });
    }

    const cleanEmail = toNull(email);
    let finalEmail = cleanEmail;

    if (cleanEmail) {
      const emailCheck = await client.query(
        'SELECT id FROM users WHERE LOWER(email) = LOWER($1)',
        [cleanEmail]
      );
      if (emailCheck.rowCount > 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'Email già esistente' });
      }
    } else {
      finalEmail = generatePlaceholderEmail(username.trim());
    }

    const plainPassword = generatePassword();
    const hashedPassword = await bcrypt.hash(plainPassword, 10);

    const result = await client.query(`
      INSERT INTO users (
        email, username, password_hash, password_plain,
        name, surname, phone, is_active
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
      RETURNING id, email, username, name, password_plain
    `, [
      finalEmail, username.trim(), hashedPassword, plainPassword,
      toNull(name), toNull(surname), toNull(phone)
    ]);

    const newUserId = result.rows[0].id;

    for (const roleId of role_ids) {
      await client.query(
        'INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)',
        [newUserId, roleId]
      );
    }

    await client.query('COMMIT');

    res.json({
      success: true,
      message: `Utente creato. Password: ${plainPassword}`,
      user: result.rows[0],
      password: plainPassword,
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('[POST /users] ERRORE:', error.message);
    res.status(500).json({ success: false, error: error.message });
  } finally {
    client.release();
  }
});

// ============================================================
// PUT /api/users/:id - Modifica utente e i suoi ruoli
// ============================================================
router.put('/:id', authenticate, isAdmin, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { id } = req.params;
    const { email, username, name, surname, role_ids, phone, is_active } = req.body;

    if (username) {
      const check = await client.query(
        'SELECT id FROM users WHERE LOWER(username) = LOWER($1) AND id != $2',
        [username.trim(), id]
      );
      if (check.rowCount > 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'Username già esistente' });
      }
    }

    const result = await client.query(`
      UPDATE users SET
        email = COALESCE($1, email),
        username = COALESCE($2, username),
        name = COALESCE($3, name),
        surname = COALESCE($4, surname),
        phone = COALESCE($5, phone),
        is_active = COALESCE($6, is_active),
        updated_at = NOW()
      WHERE id = $7
      RETURNING id, email, username, name, is_active
    `, [
      toNull(email), toNull(username), toNull(name), toNull(surname),
      toNull(phone), is_active, id
    ]);

    if (result.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Utente non trovato' });
    }

    if (role_ids && Array.isArray(role_ids)) {
      await client.query('DELETE FROM user_roles WHERE user_id = $1', [id]);
      for (const roleId of role_ids) {
        await client.query(
          'INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)',
          [id, roleId]
        );
      }
    }

    await client.query('COMMIT');
    res.json({ success: true, message: 'Utente aggiornato', user: result.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('[PUT /users/:id] ERRORE:', error.message);
    res.status(500).json({ success: false, error: error.message });
  } finally {
    client.release();
  }
});

// ============================================================
// POST /api/users/:id/regenerate-password
// ============================================================
router.post('/:id/regenerate-password', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const plainPassword = generatePassword();
    const hashedPassword = await bcrypt.hash(plainPassword, 10);

    const result = await pool.query(`
      UPDATE users SET password_hash = $1, password_plain = $2, updated_at = NOW()
      WHERE id = $3
      RETURNING id, username, password_plain
    `, [hashedPassword, plainPassword, id]);

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Utente non trovato' });
    }
    res.json({ success: true, message: 'Password rigenerata', password: plainPassword, user: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// DELETE /api/users/:id - Disattiva utente e libera lo username
// ============================================================
router.delete('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    if (parseInt(id) === req.user.id) {
      return res.status(400).json({ success: false, message: 'Non puoi disattivare te stesso' });
    }

    const userRes = await pool.query('SELECT username FROM users WHERE id = $1', [id]);
    if (userRes.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Utente non trovato' });
    }
    
    const oldUsername = userRes.rows[0].username;
    const timestamp = Date.now();
    const newUsername = `${oldUsername}_deleted_${timestamp}`;

    await pool.query(`
      UPDATE users SET 
        is_active = FALSE, 
        username = $1, 
        updated_at = NOW()
      WHERE id = $2
    `, [newUsername, id]);

    res.json({ success: true, message: 'Utente disattivato e username liberato' });
  } catch (error) {
    console.error('[DELETE /users/:id]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// DELETE /api/users/:id/soft - Eliminazione logica (sparisce dalla lista)
// ============================================================
router.delete('/:id/soft', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    if (parseInt(id) === req.user.id) {
      return res.status(400).json({ success: false, message: 'Non puoi eliminare te stesso' });
    }

    const result = await pool.query(`
      UPDATE users SET deleted_at = NOW(), updated_at = NOW()
      WHERE id = $1 AND deleted_at IS NULL
      RETURNING id, username
    `, [id]);

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Utente non trovato o già eliminato' });
    }

    res.json({ success: true, message: 'Utente spostato nel cestino' });
  } catch (error) {
    console.error('[DELETE /users/:id/soft]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// PUT /api/users/:id/reactivate - Riattiva utente
// ============================================================
router.put('/:id/reactivate', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(`
      UPDATE users SET is_active = TRUE, updated_at = NOW()
      WHERE id = $1 RETURNING id, username
    `, [id]);

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Utente non trovato' });
    }
    res.json({ success: true, message: 'Utente riattivato' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;