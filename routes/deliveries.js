// routes/deliveries.js
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

// GET /api/deliveries/schedules - Giorni di consegna
router.get('/schedules', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT * FROM delivery_schedules
      WHERE is_active = TRUE
      ORDER BY day_of_week
    `);
    res.json({ success: true, schedules: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/deliveries/schedules
router.post('/schedules', authenticate, isAdmin, async (req, res) => {
  try {
    const { name, day_of_week, delivery_window_start, delivery_window_end, note } = req.body;
    const result = await pool.query(`
      INSERT INTO delivery_schedules (name, day_of_week, delivery_window_start, delivery_window_end, note)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id, name
    `, [name, day_of_week, delivery_window_start, delivery_window_end, note]);
    res.json({ success: true, message: 'Piano consegna creato', schedule: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/deliveries/routes - Percorsi consegna
router.get('/routes', authenticate, isAdmin, async (req, res) => {
  try {
    const { date } = req.query;
    let query = `
      SELECT r.*, u.name AS driver_name,
        (SELECT COUNT(*) FROM delivery_route_stops WHERE route_id = r.id) AS stops_count
      FROM delivery_routes r
      LEFT JOIN users u ON u.id = r.driver_id
    `;
    const params = [];
    if (date) {
      query += ' WHERE r.delivery_date = $1';
      params.push(date);
    }
    query += ' ORDER BY r.delivery_date DESC LIMIT 50';

    const result = await pool.query(query, params);
    res.json({ success: true, routes: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/deliveries/routes/:id - Dettaglio percorso con tappe
router.get('/routes/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const route = await pool.query('SELECT * FROM delivery_routes WHERE id = $1', [id]);
    if (route.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Percorso non trovato' });
    }
    const stops = await pool.query(`
      SELECT s.*, c.company_name AS client_name, c.address AS client_address, c.phone AS client_phone
      FROM delivery_route_stops s
      LEFT JOIN clients c ON c.id = s.client_id
      WHERE s.route_id = $1
      ORDER BY s.stop_order
    `, [id]);
    res.json({ success: true, route: route.rows[0], stops: stops.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;
