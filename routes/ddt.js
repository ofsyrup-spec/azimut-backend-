// routes/ddt.js
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

const SENDER = {
  name: 'AZIMUT STORE SRL',
  address: 'VIA MATERDOMINI 2, 73010 ARNESANO (LE)',
  vat: '04451350757',
};

async function generateDdtNumber(client) {
  const year = new Date().getFullYear();
  const r = await client.query(
    `SELECT ddt_number FROM ddt WHERE ddt_number LIKE $1 ORDER BY id DESC LIMIT 1`,
    [`DDT-${year}-%`]
  );
  let next = 1;
  if (r.rows.length > 0) {
    const m = r.rows[0].ddt_number.match(/DDT-\d{4}-(\d+)/);
    if (m) next = parseInt(m[1], 10) + 1;
  }
  return `DDT-${year}-${String(next).padStart(4, '0')}`;
}

// GET /api/ddt - Lista DDT
router.get('/', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT d.*, c.company_name AS client_name, o.order_number
      FROM ddt d
      LEFT JOIN clients c ON c.id = d.client_id
      LEFT JOIN orders o ON o.id = d.order_id
      WHERE d.deleted_at IS NULL
      ORDER BY d.ddt_date DESC, d.id DESC
    `);
    res.json({ success: true, ddts: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/ddt/:id - Dettaglio DDT
router.get('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const ddt = await pool.query(
      `SELECT d.*, c.company_name AS client_name, o.order_number
       FROM ddt d
       LEFT JOIN clients c ON c.id = d.client_id
       LEFT JOIN orders o ON o.id = d.order_id
       WHERE d.id = $1 AND d.deleted_at IS NULL`,
      [req.params.id]
    );
    if (ddt.rows.length === 0) return res.status(404).json({ success: false, message: 'DDT non trovato' });
    
    let lines = { rows: [] };
    
    if (ddt.rows[0].order_id) {
      lines = await pool.query(`SELECT * FROM order_lines WHERE order_id = $1 ORDER BY id`, [ddt.rows[0].order_id]);
    } else {
      lines = await pool.query(
        `SELECT l.*, p.base_price as unit_net_price, p.vat_rate, p.code as product_code, p.name as product_name 
         FROM ddt_lines l
         LEFT JOIN products p ON p.id = l.product_id
         WHERE l.ddt_id = $1 ORDER BY l.id`, 
        [req.params.id]
      );
    }
    
    res.json({ success: true, ddt: ddt.rows[0], lines: lines.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/ddt - Crea DDT manuale
router.post('/', authenticate, isAdmin, async (req, res) => {
  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');
    const { ddt_number, client_id, transport_reason, notes, lines } = req.body;

    if (!client_id) throw new Error('Cliente obbligatorio');
    if (!lines || lines.length === 0) throw new Error('Inserisci almeno una riga');

    const cliRes = await dbClient.query('SELECT * FROM clients WHERE id = $1', [client_id]);
    if (cliRes.rowCount === 0) throw new Error('Cliente non trovato');
    const cli = cliRes.rows[0];

    let finalNumber = ddt_number ? ddt_number.trim() : await generateDdtNumber(dbClient);

    let totQty = 0;
    for (const l of lines) {
      totQty += parseFloat(l.quantity) || 0;
    }

    const insertRes = await dbClient.query(`
      INSERT INTO ddt (
        ddt_number, ddt_date, client_id, 
        sender_name, sender_address, sender_vat,
        recipient_name, recipient_address, recipient_vat,
        total_quantity, total_value, transport_reason, notes, status
      ) VALUES ($1, CURRENT_DATE, $2, $3, $4, $5, $6, $7, $8, $9, 0, $10, $11, 'emesso')
      RETURNING id
    `, [
      finalNumber, client_id,
      SENDER.name, SENDER.address, SENDER.vat,
      cli.company_name, cli.address || cli.delivery_address || '', cli.vat_number || '',
      totQty, transport_reason || 'Vendita', notes || '',
    ]);

    const ddtId = insertRes.rows[0].id;

    for (const l of lines) {
      await dbClient.query(`
        INSERT INTO ddt_lines (
          ddt_id, product_id, product_code, product_name, quantity, unit
        ) VALUES ($1, $2, $3, $4, $5, 'pz')
      `, [ddtId, l.product_id, l.product_code, l.product_name, l.quantity]);
    }

    const sumRes = await dbClient.query(`
      SELECT SUM(dl.quantity * p.base_price) as total_net
      FROM ddt_lines dl
      LEFT JOIN products p ON p.id = dl.product_id
      WHERE dl.ddt_id = $1
    `, [ddtId]);

    if (sumRes.rows[0].total_net) {
      await dbClient.query(`UPDATE ddt SET total_value = $1 WHERE id = $2`, [sumRes.rows[0].total_net, ddtId]);
    }

    await dbClient.query('COMMIT');
    res.json({ success: true, message: 'DDT creato', ddt_id: ddtId });
  } catch (error) {
    await dbClient.query('ROLLBACK');
    console.error('[POST DDT]', error.message);
    res.status(500).json({ success: false, error: error.message });
  } finally {
    dbClient.release();
  }
});

// PUT /api/ddt/:id
router.put('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { courier, tracking_number, status, notes } = req.body;
    const result = await pool.query(`
      UPDATE ddt SET
        courier = COALESCE($1, courier),
        tracking_number = COALESCE($2, tracking_number),
        status = COALESCE($3, status),
        notes = COALESCE($4, notes),
        updated_at = NOW()
      WHERE id = $5 AND deleted_at IS NULL
      RETURNING *
    `, [courier, tracking_number, status, notes, id]);
    if (result.rowCount === 0) return res.status(404).json({ success: false, message: 'DDT non trovato' });
    res.json({ success: true, ddt: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// DELETE /api/ddt/:id
router.delete('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      `UPDATE ddt SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING order_id`,
      [req.params.id]
    );
    if (result.rowCount === 0) return res.status(404).json({ success: false, message: 'DDT non trovato' });
    if (result.rows[0].order_id) {
      await pool.query(`UPDATE orders SET ddt_generated = false WHERE id = $1`, [result.rows[0].order_id]);
    }
    res.json({ success: true, message: 'DDT spostato nel cestino' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/ddt/:id/pdf-data
router.get('/:id/pdf-data', authenticate, isAdmin, async (req, res) => {
  try {
    const ddt = await pool.query(`SELECT * FROM ddt WHERE id = $1 AND deleted_at IS NULL`, [req.params.id]);
    if (ddt.rows.length === 0) return res.status(404).json({ success: false, message: 'DDT non trovato' });
    
    let lines = { rows: [] };
    if (ddt.rows[0].order_id) {
      lines = await pool.query(`SELECT * FROM order_lines WHERE order_id = $1 ORDER BY id`, [ddt.rows[0].order_id]);
    } else {
      lines = await pool.query(
        `SELECT l.*, p.base_price as unit_net_price, p.vat_rate, p.code as product_code, p.name as product_name 
         FROM ddt_lines l
         LEFT JOIN products p ON p.id = l.product_id
         WHERE l.ddt_id = $1 ORDER BY l.id`, 
        [req.params.id]
      );
    }

    // Recupera i dati dell'azienda per il logo e l'intestazione
    const settingsRes = await pool.query(`
      SELECT key, value FROM settings 
      WHERE key IN ('company_name', 'company_vat', 'company_address', 'company_email', 'company_phone', 'company_logo_url')
    `);
    const company = {};
    settingsRes.rows.forEach((r) => { company[r.key] = r.value; });
    
    res.json({ success: true, ddt: ddt.rows[0], lines: lines.rows, company });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;