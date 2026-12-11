// routes/campaigns.js
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

router.get('/', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query(`SELECT c.*, r.name AS role_name FROM campaigns c LEFT JOIN client_roles r ON r.id = c.target_role_id WHERE c.deleted_at IS NULL ORDER BY c.created_at DESC`);
    res.json({ success: true, campaigns: result.rows });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

router.post('/', authenticate, isAdmin, async (req, res) => {
  try {
    const { name, target_role_id, status, valid_from, valid_to, show_banner, send_whatsapp, send_email } = req.body;
    if (!name) return res.status(400).json({ success: false, message: 'Nome obbligatorio' });
    const result = await pool.query(`INSERT INTO campaigns (name, target_role_id, status, valid_from, valid_to, show_banner, send_whatsapp, send_email, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`, [name, target_role_id || null, status || 'bozza', valid_from || null, valid_to || null, show_banner || false, send_whatsapp || false, send_email || false, req.user.id]);
    res.json({ success: true, message: 'Campagna creata', campaign: result.rows[0] });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

router.delete('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query('UPDATE campaigns SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id', [req.params.id]);
    if (result.rowCount === 0) return res.status(404).json({ success: false, message: 'Campagna non trovata' });
    res.json({ success: true, message: 'Campagna eliminata' });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

module.exports = router;
