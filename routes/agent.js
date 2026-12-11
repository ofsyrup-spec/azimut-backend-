// routes/agent.js
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate } = require('../middleware/auth');

// Middleware: solo agente o admin
const isAgent = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Non autenticato' });
  }
  if (req.user.role !== 'agente' && req.user.role !== 'admin') {
    return res.status(403).json({
      success: false,
      message: 'Accesso riservato agli agenti',
    });
  }
  next();
};

// ============================================================
// GET /api/agent/dashboard
// KPI dashboard agente (clienti, preventivi, ordini mese)
// ============================================================
router.get('/dashboard', authenticate, isAgent, async (req, res) => {
  try {
    const agentId = req.user.id;

    // Clienti assegnati
    const clients = await pool.query(`
      SELECT COUNT(*) AS total
      FROM clients
      WHERE assigned_agent_id = $1::int
        AND deleted_at IS NULL
    `, [agentId]);

    // Preventivi dell'agente (questo mese)
    const quotes = await pool.query(`
      SELECT
        COUNT(*) AS total,
        COALESCE(SUM(total_gross), 0) AS value
      FROM quotes
      WHERE agent_id = $1::int
        AND created_at >= DATE_TRUNC('month', CURRENT_DATE)
    `, [agentId]);

    // Ordini dell'agente (questo mese)
    const orders = await pool.query(`
      SELECT
        COUNT(*) AS total,
        COALESCE(SUM(total_gross), 0) AS value
      FROM orders
      WHERE agent_id = $1::int
        AND created_at >= DATE_TRUNC('month', CURRENT_DATE)
    `, [agentId]);

    // Clienti liberi (senza agente)
    const freeClients = await pool.query(`
      SELECT COUNT(*) AS total
      FROM clients
      WHERE assigned_agent_id IS NULL
        AND deleted_at IS NULL
    `);

    res.json({
      success: true,
      dashboard: {
        my_clients: parseInt(clients.rows[0].total, 10),
        free_clients: parseInt(freeClients.rows[0].total, 10),
        month_quotes: {
          total: parseInt(quotes.rows[0].total, 10),
          value: parseFloat(quotes.rows[0].value),
        },
        month_orders: {
          total: parseInt(orders.rows[0].total, 10),
          value: parseFloat(orders.rows[0].value),
        },
      },
    });
  } catch (error) {
    console.error('[GET /agent/dashboard]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/agent/my-clients
// Lista clienti assegnati all'agente
// ============================================================
router.get('/my-clients', authenticate, isAgent, async (req, res) => {
  try {
    const agentId = req.user.id;
    const result = await pool.query(`
      SELECT
        c.id, c.company_name, c.vat_number, c.email, c.phone,
        c.address, c.city, c.postal_code, c.province,
        c.assigned_agent_id, c.is_active, c.created_at
      FROM clients c
      WHERE c.assigned_agent_id = $1::int
        AND c.deleted_at IS NULL
      ORDER BY c.company_name
    `, [agentId]);
    res.json({ success: true, clients: result.rows });
  } catch (error) {
    console.error('[GET /agent/my-clients]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/agent/free-clients
// Lista clienti liberi (senza agente)
// ============================================================
router.get('/free-clients', authenticate, isAgent, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        c.id, c.company_name, c.vat_number, c.email, c.phone,
        c.address, c.city, c.postal_code, c.province, c.created_at
      FROM clients c
      WHERE c.assigned_agent_id IS NULL
        AND c.deleted_at IS NULL
      ORDER BY c.company_name
      LIMIT 200
    `);
    res.json({ success: true, clients: result.rows });
  } catch (error) {
    console.error('[GET /agent/free-clients]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/agent/take-client/:id
// L'agente si prende un cliente libero
// ============================================================
router.post('/take-client/:id', authenticate, isAgent, async (req, res) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    const agentId = req.user.id;

    if (isNaN(clientId)) {
      return res.status(400).json({ success: false, error: 'clientId non valido' });
    }

    // Verifica che il cliente sia libero
    const check = await pool.query(`
      SELECT id, company_name, assigned_agent_id
      FROM clients
      WHERE id = $1::int AND deleted_at IS NULL
    `, [clientId]);

    if (check.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Cliente non trovato' });
    }

    if (check.rows[0].assigned_agent_id) {
      return res.status(400).json({
        success: false,
        error: 'Cliente già assegnato a un altro agente',
      });
    }

    await pool.query(`
      UPDATE clients SET assigned_agent_id = $1::int
      WHERE id = $2::int
    `, [agentId, clientId]);

    res.json({
      success: true,
      message: `Cliente "${check.rows[0].company_name}" preso in carico`,
    });
  } catch (error) {
    console.error('[POST /agent/take-client/:id]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/agent/release-client/:id
// L'agente rilascia un suo cliente (torna libero)
// ============================================================
router.post('/release-client/:id', authenticate, isAgent, async (req, res) => {
  try {
    const clientId = parseInt(req.params.id, 10);
    const agentId = req.user.id;

    if (isNaN(clientId)) {
      return res.status(400).json({ success: false, error: 'clientId non valido' });
    }

    const result = await pool.query(`
      UPDATE clients SET assigned_agent_id = NULL
      WHERE id = $1::int AND assigned_agent_id = $2::int
      RETURNING id, company_name
    `, [clientId, agentId]);

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Cliente non trovato o non assegnato a te',
      });
    }

    res.json({
      success: true,
      message: `Cliente "${result.rows[0].company_name}" rilasciato`,
    });
  } catch (error) {
    console.error('[POST /agent/release-client/:id]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/agent/my-quotes
// Preventivi dell'agente
// ============================================================
router.get('/my-quotes', authenticate, isAgent, async (req, res) => {
  try {
    const agentId = req.user.id;
    const result = await pool.query(`
      SELECT
        q.id, q.quote_number, q.quote_date, q.client_company,
        q.total_gross, q.status, q.agent_id, q.created_at
      FROM quotes q
      WHERE q.agent_id = $1::int
        AND q.deleted_at IS NULL
      ORDER BY q.created_at DESC
      LIMIT 100
    `, [agentId]);
    res.json({ success: true, quotes: result.rows });
  } catch (error) {
    console.error('[GET /agent/my-quotes]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/agent/my-orders
// Ordini dell'agente
// ============================================================
router.get('/my-orders', authenticate, isAgent, async (req, res) => {
  try {
    const agentId = req.user.id;
    const result = await pool.query(`
      SELECT
        o.id, o.order_number, o.order_date, o.client_company,
        o.total_gross, o.status, o.agent_id, o.created_at
      FROM orders o
      WHERE o.agent_id = $1::int
        AND o.deleted_at IS NULL
      ORDER BY o.created_at DESC
      LIMIT 100
    `, [agentId]);
    res.json({ success: true, orders: result.rows });
  } catch (error) {
    console.error('[GET /agent/my-orders]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// ADMIN: POST /api/agent/assign-client
// Admin assegna un cliente a un agente specifico
// Body: { clientId, agentId } (agentId può essere null per liberare)
// ============================================================
router.post('/assign-client', authenticate, async (req, res) => {
  try {
    if (req.user.role !== 'admin' && req.user.role !== 'operatore') {
      return res.status(403).json({ success: false, error: 'Solo admin' });
    }

    const { clientId, agentId } = req.body;
    if (!clientId) {
      return res.status(400).json({ success: false, error: 'clientId obbligatorio' });
    }

    // Se agentId è null → libera il cliente
    if (agentId === null || agentId === undefined || agentId === '') {
      await pool.query(`
        UPDATE clients SET assigned_agent_id = NULL WHERE id = $1::int
      `, [parseInt(clientId, 10)]);
      return res.json({ success: true, message: 'Cliente liberato' });
    }

    // Verifica che l'agente esista
    const agent = await pool.query(`
      SELECT id, name FROM users WHERE id = $1::int AND role = 'agente'
    `, [parseInt(agentId, 10)]);

    if (agent.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Agente non trovato' });
    }

    await pool.query(`
      UPDATE clients SET assigned_agent_id = $1::int WHERE id = $2::int
    `, [parseInt(agentId, 10), parseInt(clientId, 10)]);

    res.json({
      success: true,
      message: `Cliente assegnato a ${agent.rows[0].name}`,
    });
  } catch (error) {
    console.error('[POST /agent/assign-client]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// ADMIN: GET /api/agent/list
// Lista di tutti gli agenti
// ============================================================
router.get('/list', authenticate, async (req, res) => {
  try {
    if (req.user.role !== 'admin' && req.user.role !== 'operatore') {
      return res.status(403).json({ success: false, error: 'Solo admin' });
    }

    const result = await pool.query(`
      SELECT id, username, name, email
      FROM users
      WHERE role = 'agente'
      ORDER BY name
    `);
    res.json({ success: true, agents: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;