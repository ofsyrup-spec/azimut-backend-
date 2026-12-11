// routes/invoices.js
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');
const { getCompanySettings } = require('../utils/companySettings');

// GET /api/invoices - Lista fatture
router.get('/', authenticate, isAdmin, async (req, res) => {
  try {
    const { client_id, from_date, to_date, payment_status } = req.query;
    let query = `
      SELECT i.*, c.company_name AS client_company
      FROM invoices i
      LEFT JOIN clients c ON c.id = i.client_id
      WHERE i.deleted_at IS NULL
    `;
    const params = [];
    if (client_id) { params.push(client_id); query += ` AND i.client_id = $${params.length}`; }
    if (from_date) { params.push(from_date); query += ` AND i.invoice_date >= $${params.length}`; }
    if (to_date) { params.push(to_date); query += ` AND i.invoice_date <= $${params.length}`; }
    if (payment_status) { params.push(payment_status); query += ` AND i.payment_status = $${params.length}`; }
    query += ` ORDER BY i.invoice_date DESC, i.id DESC`;
    const result = await pool.query(query, params);
    res.json({ success: true, invoices: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/invoices/:id - Dettaglio fattura
router.get('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const invoice = await pool.query(`
      SELECT i.*, c.company_name AS client_company
      FROM invoices i LEFT JOIN clients c ON c.id = i.client_id
      WHERE i.id = $1 AND i.deleted_at IS NULL
    `, [id]);
    if (invoice.rows.length === 0) return res.status(404).json({ success: false, message: 'Fattura non trovata' });
    const lines = await pool.query('SELECT * FROM invoice_lines WHERE invoice_id = $1 ORDER BY id', [id]);
    res.json({ success: true, invoice: invoice.rows[0], lines: lines.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/invoices - Crea fattura vendita
router.post('/', authenticate, isAdmin, async (req, res) => {
  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');

    const {
      invoice_number, invoice_date, due_date, client_id, notes,
      codice_univoco, transport_amount, lines
    } = req.body;

    if (!invoice_number || !client_id || !lines || lines.length === 0) {
      await dbClient.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Dati fattura incompleti' });
    }

    const transport = parseFloat(transport_amount) || 0;

    // Calcolo totali
    let subtotalNet = 0;
    let totalIva = 0;
    for (const line of lines) {
      const qty = parseFloat(line.quantity) || 0;
      const price = parseFloat(line.unit_net_price) || 0;
      const disc = parseFloat(line.discount_percent) || 0;
      const vat = parseFloat(line.vat_rate) || 22;
      const lineNet = qty * price * (1 - disc / 100);
      subtotalNet += lineNet;
      totalIva += lineNet * (vat / 100);
    }
    subtotalNet += transport;
    const totalGross = subtotalNet + totalIva;

    // Inserisci fattura
    const invoiceRes = await dbClient.query(`
      INSERT INTO invoices (
        codice_univoco, invoice_number, invoice_date, due_date, client_id, notes,
        subtotal_net, iva_amount, total_gross, transport_amount, payment_status, status
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'da_pagare', 'emessa')
      RETURNING id
    `, [
      codice_univoco || null,
      invoice_number,
      invoice_date,
      due_date || null,
      client_id,
      notes || null,
      Math.round(subtotalNet * 100) / 100,
      Math.round(totalIva * 100) / 100,
      Math.round(totalGross * 100) / 100,
      transport
    ]);

    const invoiceId = invoiceRes.rows[0].id;

    // Inserisci righe e salva storico prezzi
    for (const line of lines) {
      const qty = parseFloat(line.quantity) || 0;
      const price = parseFloat(line.unit_net_price) || 0;
      const disc = parseFloat(line.discount_percent) || 0;
      const vat = parseFloat(line.vat_rate) || 22;
      const lineNet = qty * price * (1 - disc / 100);
      const lineVat = lineNet * (vat / 100);
      const lineGross = lineNet + lineVat;

      await dbClient.query(`
        INSERT INTO invoice_lines (
          invoice_id, product_id, product_code, product_name,
          quantity, unit_net_price, discount_percent, vat_rate,
          total_net_line, total_gross_line
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      `, [
        invoiceId, line.product_id || null, line.product_code, line.product_name,
        qty, price, disc, vat,
        Math.round(lineNet * 100) / 100,
        Math.round(lineGross * 100) / 100
      ]);

      if (line.product_id) {
        await dbClient.query(`
          INSERT INTO price_history (client_id, product_id, price)
          VALUES ($1, $2, $3)
        `, [client_id, line.product_id, price]);
      }
    }

    await dbClient.query('COMMIT');
    res.status(201).json({ success: true, invoice: { id: invoiceId } });
  } catch (error) {
    await dbClient.query('ROLLBACK');
    console.error('[POST /invoices]', error.message);
    res.status(500).json({ success: false, error: error.message });
  } finally {
    dbClient.release();
  }
});

// POST /api/invoices/:id/pay - Registra pagamento
router.post('/:id/pay', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { amount, payment_date, payment_method } = req.body;

    const invoice = await pool.query('SELECT total_gross, paid_amount FROM invoices WHERE id = $1 AND deleted_at IS NULL', [id]);
    if (invoice.rows.length === 0) return res.status(404).json({ error: 'Fattura non trovata' });

    const currentPaid = parseFloat(invoice.rows[0].paid_amount) || 0;
    const newPaid = currentPaid + parseFloat(amount);
    const total = parseFloat(invoice.rows[0].total_gross);
    const payment_status = newPaid >= total ? 'pagata' : 'parziale';

    await pool.query('UPDATE invoices SET paid_amount = $1, payment_status = $2, payment_date = $3, payment_method = $4, updated_at = NOW() WHERE id = $5', [newPaid, payment_status, payment_date || new Date().toISOString().split('T')[0], payment_method, id]);

    res.json({ success: true, message: 'Pagamento registrato' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// DELETE /api/invoices/:id - Soft delete
router.delete('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query('UPDATE invoices SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id', [req.params.id]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'Fattura non trovata' });
    res.json({ success: true, message: 'Fattura spostata nel cestino' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ✅ GET /api/invoices/:id/pdf-data - Dati per il PDF (con dati aziendali)
router.get('/:id/pdf-data', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const invoice = await pool.query('SELECT * FROM invoices WHERE id = $1 AND deleted_at IS NULL', [id]);
    if (invoice.rows.length === 0) return res.status(404).json({ error: 'Fattura non trovata' });

    const lines = await pool.query('SELECT * FROM invoice_lines WHERE invoice_id = $1 ORDER BY id', [id]);

    let client = null;
    if (invoice.rows[0].client_id) {
      const clientRes = await pool.query('SELECT * FROM clients WHERE id = $1', [invoice.rows[0].client_id]);
      if (clientRes.rows.length > 0) client = clientRes.rows[0];
    }

    // ✅ RECUPERA I DATI AZIENDALI DA SETTINGS
    const company = await getCompanySettings();

    res.json({
      success: true,
      invoice: invoice.rows[0],
      lines: lines.rows,
      client,
      company, // ✅ ORA L'OGGETTO COMPANY È SEMPRE PRESENTE
    });
  } catch (error) {
    console.error('ERRORE PDF-DATA:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;