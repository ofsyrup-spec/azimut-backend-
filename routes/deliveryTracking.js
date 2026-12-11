// routes/deliveryTracking.js
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

// ============================================================
// GET /api/tracking/active
// Lista consegne in corso CON corriere assegnato
// ============================================================
router.get('/active', authenticate, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        d.id, d.ddt_number, d.ddt_date, d.recipient_name, d.recipient_address,
        d.status, d.courier, d.assigned_courier_id,
        d.current_lat, d.current_lng, d.last_position_at,
        d.delivery_started_at, d.delivery_completed_at, d.delivery_eta,
        d.destination_lat, d.destination_lng,
        u.name AS courier_name
      FROM ddt d
      LEFT JOIN users u ON u.id = d.assigned_courier_id
      WHERE d.deleted_at IS NULL
        AND d.status IN ('in_transito', 'in_consegna')
        AND d.assigned_courier_id IS NOT NULL
      ORDER BY d.last_position_at DESC NULLS LAST, d.created_at DESC
    `);

    res.json({ success: true, deliveries: result.rows });
  } catch (error) {
    console.error('[GET /tracking/active]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/tracking/unassigned/list
// Lista DDT non ancora assegnati a un corriere
// ============================================================
router.get('/unassigned/list', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        d.id, d.ddt_number, d.ddt_date,
        d.recipient_name, d.recipient_address,
        d.status, d.created_at
      FROM ddt d
      WHERE d.deleted_at IS NULL
        AND d.assigned_courier_id IS NULL
        AND d.status NOT IN ('consegnato', 'fallito')
      ORDER BY d.created_at DESC
      LIMIT 100
    `);
    res.json({ success: true, deliveries: result.rows });
  } catch (error) {
    console.error('[GET /tracking/unassigned/list]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/tracking/couriers/list
// Lista corrieri disponibili
// ============================================================
router.get('/couriers/list', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, username, name, email
      FROM users
      WHERE role = 'corriere'
      ORDER BY name
    `);
    res.json({ success: true, couriers: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/tracking/my-deliveries
// Consegne assegnate al corriere loggato
// ============================================================
router.get('/my-deliveries', authenticate, async (req, res) => {
  try {
    if (req.user.role !== 'corriere' && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, error: 'Permesso negato' });
    }

    const result = await pool.query(`
      SELECT
        d.id, d.ddt_number, d.ddt_date,
        d.recipient_name, d.recipient_address,
        d.status, d.current_lat, d.current_lng, d.last_position_at,
        d.delivery_eta, d.destination_lat, d.destination_lng
      FROM ddt d
      WHERE d.deleted_at IS NULL
        AND d.assigned_courier_id = $1::int
        AND d.status NOT IN ('consegnato', 'fallito')
      ORDER BY d.delivery_eta ASC NULLS LAST, d.created_at DESC
    `, [req.user.id]);

    res.json({ success: true, deliveries: result.rows });
  } catch (error) {
    console.error('[GET /tracking/my-deliveries]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/tracking/:ddtId/positions
// Storico posizioni (max 500)
// ============================================================
router.get('/:ddtId/positions', authenticate, async (req, res) => {
  try {
    const { ddtId } = req.params;
    const result = await pool.query(`
      SELECT lat, lng, accuracy, speed, heading, recorded_at
      FROM delivery_tracking
      WHERE ddt_id = $1::int
      ORDER BY recorded_at ASC
      LIMIT 500
    `, [parseInt(ddtId, 10)]);
    res.json({ success: true, positions: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/tracking/:ddtId
// Tracking di un singolo DDT
// ============================================================
router.get('/:ddtId', authenticate, async (req, res) => {
  try {
    const { ddtId } = req.params;

    const ddtRes = await pool.query(`
      SELECT
        d.*,
        u.name AS courier_name
      FROM ddt d
      LEFT JOIN users u ON u.id = d.assigned_courier_id
      WHERE d.id = $1::int AND d.deleted_at IS NULL
    `, [parseInt(ddtId, 10)]);

    if (ddtRes.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'DDT non trovato' });
    }

    const posRes = await pool.query(`
      SELECT lat, lng, accuracy, speed, heading, recorded_at
      FROM delivery_tracking
      WHERE ddt_id = $1::int
      ORDER BY recorded_at DESC
      LIMIT 100
    `, [parseInt(ddtId, 10)]);

    const evRes = await pool.query(`
      SELECT e.*, u.name AS courier_name
      FROM delivery_events e
      LEFT JOIN users u ON u.id = e.courier_id
      WHERE e.ddt_id = $1::int
      ORDER BY e.created_at DESC
      LIMIT 50
    `, [parseInt(ddtId, 10)]);

    res.json({
      success: true,
      ddt: ddtRes.rows[0],
      positions: posRes.rows,
      events: evRes.rows,
    });
  } catch (error) {
    console.error('[GET /tracking/:ddtId]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/tracking/assign
// Assegna un DDT a un corriere (con auto-geocoding)
// ============================================================
router.post('/assign', authenticate, isAdmin, async (req, res) => {
  try {
    const { ddtId, courierId } = req.body;

    if (!ddtId || !courierId) {
      return res.status(400).json({ success: false, error: 'ddtId e courierId obbligatori' });
    }

    const ddtIdInt = parseInt(ddtId, 10);
    const courierIdInt = parseInt(courierId, 10);

    const courier = await pool.query(
      "SELECT id, name FROM users WHERE id = $1::int AND role = 'corriere'",
      [courierIdInt]
    );
    if (courier.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Corriere non trovato' });
    }

    const ddtRes = await pool.query(
      'SELECT id, recipient_address, destination_lat FROM ddt WHERE id = $1::int',
      [ddtIdInt]
    );
    if (ddtRes.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'DDT non trovato' });
    }
    const ddt = ddtRes.rows[0];

    await pool.query(`
      UPDATE ddt SET
        assigned_courier_id = $1::int,
        courier = $2::varchar
      WHERE id = $3::int
    `, [courierIdInt, courier.rows[0].name, ddtIdInt]);

    // Auto-geocoding
    let geocoding = { attempted: false };
    if (!ddt.destination_lat && ddt.recipient_address) {
      geocoding.attempted = true;
      try {
        const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(ddt.recipient_address)}&limit=1&countrycodes=it`;
        const geoRes = await fetch(url, {
          headers: { 'User-Agent': 'CatalogoRicambi/1.0 (contact: admin@catalogo.local)' },
        });
        const geoData = await geoRes.json();
        if (Array.isArray(geoData) && geoData.length > 0) {
          const r = geoData[0];
          await pool.query(`
            UPDATE ddt SET
              destination_lat = $1::numeric,
              destination_lng = $2::numeric,
              destination_formatted = $3::text,
              geocoded_at = NOW()
            WHERE id = $4::int
          `, [parseFloat(r.lat), parseFloat(r.lon), r.display_name, ddtIdInt]);
          geocoding.success = true;
          geocoding.coords = { lat: parseFloat(r.lat), lng: parseFloat(r.lon) };
          console.log(`🌍 Geocoding DDT ${ddtIdInt}: ${r.lat}, ${r.lon}`);
        } else {
          geocoding.success = false;
          geocoding.error = 'Indirizzo non trovato';
        }
      } catch (geoErr) {
        geocoding.success = false;
        geocoding.error = geoErr.message;
        console.error('Geocoding error:', geoErr.message);
      }
    }

    const io = req.app.get('io');
    if (io) {
      io.emitToAdmins('tracking:assigned', {
        ddtId: ddtIdInt,
        courierId: courierIdInt,
        courierName: courier.rows[0].name,
      });
    }

    res.json({
      success: true,
      message: `DDT assegnato a ${courier.rows[0].name}`,
      geocoding,
    });
  } catch (error) {
    console.error('[POST /tracking/assign]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/tracking/unassign
// Rimuovi assegnazione corriere da un DDT
// ============================================================
router.post('/unassign', authenticate, isAdmin, async (req, res) => {
  try {
    const { ddtId } = req.body;
    if (!ddtId) {
      return res.status(400).json({ success: false, error: 'ddtId obbligatorio' });
    }
    await pool.query(`
      UPDATE ddt SET assigned_courier_id = NULL, courier = NULL
      WHERE id = $1::int
    `, [parseInt(ddtId, 10)]);
    res.json({ success: true, message: 'Assegnazione rimossa' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/tracking/register-token
// Registra token push notification (FCM)
// ============================================================
router.post('/register-token', authenticate, async (req, res) => {
  try {
    const { token, platform, deviceInfo } = req.body;

    if (!token || !platform) {
      return res.status(400).json({ success: false, error: 'token e platform obbligatori' });
    }

    await pool.query(`
      INSERT INTO push_tokens (user_id, token, platform, device_info, is_active, last_used_at)
      VALUES ($1::int, $2::text, $3::varchar, $4::text, TRUE, NOW())
      ON CONFLICT (token) DO UPDATE SET
        user_id = $1::int,
        platform = $3::varchar,
        device_info = $4::text,
        is_active = TRUE,
        last_used_at = NOW()
    `, [req.user.id, token, platform, deviceInfo || null]);

    res.json({ success: true, message: 'Token registrato' });
  } catch (error) {
    console.error('[POST /tracking/register-token]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;