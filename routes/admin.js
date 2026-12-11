// routes/admin.js
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

// ============================================================
// RUOLI CLIENTI
// ============================================================

// GET /api/admin/roles
router.get('/roles', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT r.*, COUNT(c.id) AS client_count
      FROM client_roles r
      LEFT JOIN clients c ON c.role_id = r.id AND c.is_active = TRUE
      WHERE r.is_active = TRUE
      GROUP BY r.id
      ORDER BY r.sort_order, r.name
    `);
    res.json({ success: true, roles: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/admin/roles
router.post('/roles', authenticate, isAdmin, async (req, res) => {
  try {
    const { name, description, color, default_discount } = req.body;
    if (!name) return res.status(400).json({ success: false, message: 'Nome obbligatorio' });

    const existing = await pool.query("SELECT id, is_active FROM client_roles WHERE name = $1", [name]);
    if (existing.rows.length > 0) {
      const roleId = existing.rows[0].id;
      if (existing.rows[0].is_active) return res.status(400).json({ success: false, message: 'Ruolo già esistente e attivo' });

      const reactivated = await pool.query(`
        UPDATE client_roles SET is_active = TRUE, description = $1, color = $2, default_discount = $3, updated_at = NOW()
        WHERE id = $4 RETURNING id, name, color
      `, [description, color || '#2563eb', default_discount || 0, roleId]);
      return res.json({ success: true, message: 'Ruolo ripristinato', role: reactivated.rows[0] });
    }

    const result = await pool.query(`
      INSERT INTO client_roles (name, description, color, default_discount, sort_order)
      VALUES ($1, $2, $3, $4, COALESCE((SELECT MAX(sort_order) + 1 FROM client_roles), 1))
      RETURNING id, name, color
    `, [name, description, color || '#2563eb', default_discount || 0]);

    res.json({ success: true, message: 'Ruolo creato', role: result.rows[0] });
  } catch (error) {
    console.error('[POST /admin/roles]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// PUT /api/admin/roles/:id
router.put('/roles/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, description, color, default_discount } = req.body;
    if (!name) return res.status(400).json({ success: false, message: 'Nome obbligatorio' });

    const duplicate = await pool.query("SELECT id FROM client_roles WHERE name = $1 AND id != $2", [name, id]);
    if (duplicate.rows.length > 0) return res.status(400).json({ success: false, message: 'Esiste già un altro ruolo con questo nome' });

    const result = await pool.query(`
      UPDATE client_roles SET name = $1, description = $2, color = $3, default_discount = $4, updated_at = NOW()
      WHERE id = $5 AND is_active = TRUE RETURNING id, name
    `, [name, description, color || '#2563eb', default_discount || 0, id]);

    if (result.rowCount === 0) return res.status(404).json({ success: false, message: 'Ruolo non trovato' });
    res.json({ success: true, message: 'Ruolo aggiornato', role: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// DELETE /api/admin/roles/:id
router.delete('/roles/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const check = await pool.query('SELECT COUNT(*) FROM clients WHERE role_id = $1 AND is_active = TRUE', [id]);
    if (parseInt(check.rows[0].count) > 0) return res.status(400).json({ success: false, message: 'Impossibile eliminare: ci sono clienti assegnati a questo ruolo.' });

    const result = await pool.query(`UPDATE client_roles SET is_active = FALSE WHERE id = $1 AND is_active = TRUE RETURNING id`, [id]);
    if (result.rowCount === 0) return res.status(404).json({ success: false, message: 'Ruolo non trovato' });
    res.json({ success: true, message: 'Ruolo eliminato' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// PENDING UPDATES
// ============================================================

// GET /api/admin/pending-updates
router.get('/pending-updates', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT pu.id, pu.product_id, pu.update_type, pu.source, pu.old_values, pu.new_values, pu.changes, pu.created_at,
        p.code AS product_code, p.name AS product_name
      FROM pending_updates pu
      LEFT JOIN products p ON p.id = pu.product_id
      ORDER BY pu.created_at DESC LIMIT 100
    `);
    res.json({ success: true, updates: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/admin/pending-updates/:id/approve
router.post('/pending-updates/:id/approve', authenticate, isAdmin, async (req, res) => {
  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');
    const { id } = req.params;
    const updateReq = await dbClient.query('SELECT * FROM pending_updates WHERE id = $1', [id]);
    if (updateReq.rows.length === 0) {
      await dbClient.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Richiesta non trovata' });
    }
    const { product_id, new_values } = updateReq.rows[0];
    if (new_values && typeof new_values === 'object') {
      const keys = Object.keys(new_values);
      const values = Object.values(new_values);
      const setClauses = keys.map((key, i) => `${key} = $${i + 1}`).join(', ');
      await dbClient.query(`UPDATE products SET ${setClauses}, updated_at = NOW() WHERE id = $${keys.length + 1}`, [...values, product_id]);
    }
    await dbClient.query('DELETE FROM pending_updates WHERE id = $1', [id]);
    await dbClient.query('COMMIT');
    res.json({ success: true, message: 'Aggiornamento approvato' });
  } catch (error) {
    await dbClient.query('ROLLBACK');
    res.status(500).json({ success: false, error: error.message });
  } finally {
    dbClient.release();
  }
});

// POST /api/admin/pending-updates/:id/reject
router.post('/pending-updates/:id/reject', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query('DELETE FROM pending_updates WHERE id = $1', [id]);
    res.json({ success: true, message: 'Aggiornamento rifiutato' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// NOTIFICHE
// ============================================================

// GET /api/admin/notifications
router.get('/notifications', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, type, title, message, link, is_read, created_at
      FROM notifications
      WHERE user_id = $1 AND is_read = FALSE
      ORDER BY created_at DESC LIMIT 50
    `, [req.user.id]);
    res.json({ success: true, notifications: result.rows, count: result.rowCount });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// PUT /api/admin/notifications/:id/read
router.put('/notifications/:id/read', authenticate, isAdmin, async (req, res) => {
  try {
    await pool.query('UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// PUT /api/admin/notifications/read-all
router.put('/notifications/read-all', authenticate, isAdmin, async (req, res) => {
  try {
    await pool.query('UPDATE notifications SET is_read = TRUE WHERE user_id = $1', [req.user.id]);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// DASHBOARD (Versione Sicura con Ordini)
// ============================================================

router.get('/dashboard', authenticate, isAdmin, async (req, res) => {
  try {
    const clientsRes = await pool.query('SELECT COUNT(*) FROM clients WHERE deleted_at IS NULL');
    const suppliersRes = await pool.query('SELECT COUNT(*) FROM suppliers');
    const productsRes = await pool.query('SELECT COUNT(*) FROM products');
    
    let quotesCount = 0;
    let invoicesCount = 0;
    let ordersCount = 0; // <-- Sostituito notificationsCount con ordersCount
    
    try { 
      const q = await pool.query('SELECT COUNT(*) FROM quotes');
      quotesCount = parseInt(q.rows[0].count);
    } catch (e) { /* ignore */ }
    
    try { 
      const i = await pool.query('SELECT COUNT(*) FROM invoices');
      invoicesCount = parseInt(i.rows[0].count);
    } catch (e) { /* ignore */ }

    // ✅ Conteggio ordini clienti in attesa (non ancora fatturati)
    try { 
      const o = await pool.query("SELECT COUNT(*) FROM orders WHERE status != 'fatturato' AND deleted_at IS NULL");
      ordersCount = parseInt(o.rows[0].count);
    } catch (e) { /* ignore */ }

    res.json({
      success: true,
      stats: {
        clients: parseInt(clientsRes.rows[0].count),
        suppliers: parseInt(suppliersRes.rows[0].count),
        products: parseInt(productsRes.rows[0].count),
        quotes: quotesCount,
        invoices: invoicesCount,
        orders: ordersCount, // <-- Passiamo orders invece di notifications
      },
      pending_updates: []
    });
  } catch (error) {
    console.error('ERRORE DASHBOARD:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;