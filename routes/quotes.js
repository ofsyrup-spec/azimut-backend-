// routes/quotes.js
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

// GET /api/quotes
router.get('/', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT q.id, q.quote_number, q.quote_date, q.valid_until,
        q.status, q.total_gross, q.order_id, q.invoice_id,
        c.company_name AS client_name
      FROM quotes q
      LEFT JOIN clients c ON c.id = q.client_id
      WHERE q.deleted_at IS NULL
      ORDER BY q.quote_date DESC
      LIMIT 100
    `);
    res.json({ success: true, quotes: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/quotes/:id
router.get('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const quote = await pool.query('SELECT * FROM quotes WHERE id = $1 AND deleted_at IS NULL', [id]);
    if (quote.rows.length === 0) return res.status(404).json({ success: false, message: 'Richiesta non trovata' });
    const lines = await pool.query('SELECT * FROM quote_lines WHERE quote_id = $1 ORDER BY id', [id]);
    res.json({ success: true, quote: quote.rows[0], lines: lines.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/quotes - Crea richiesta
router.post('/', authenticate, isAdmin, async (req, res) => {
  console.log('🚀 [POST /quotes] Ricevuta richiesta di creazione preventivo');
  console.log('Dati ricevuti dal frontend:', req.body);

  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');
    const { client_id, valid_until, client_note, internal_note, lines } = req.body;

    const parsedClientId = parseInt(client_id, 10);
    console.log(`🔍 Cerco il cliente con ID: ${parsedClientId}`);
    
    // CONTROLLO 1: L'ID è un numero?
    if (!parsedClientId || isNaN(parsedClientId)) {
       await dbClient.query('ROLLBACK');
       console.log('❌ ID Cliente non valido (non è un numero)');
       return res.status(400).json({ success: false, message: 'Devi selezionare un cliente valido dalla lista' });
    }

    if (!lines || lines.length === 0) {
      await dbClient.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Aggiungi almeno un articolo' });
    }

    // CONTROLLO 2: Il cliente esiste nel DB?
    const client = await dbClient.query('SELECT * FROM clients WHERE id = $1', [parsedClientId]);
    if (client.rows.length === 0) {
      await dbClient.query('ROLLBACK');
      console.log(`❌ Cliente con ID ${parsedClientId} NON TROVATO nel database`);
      return res.status(400).json({ 
        success: false, 
        message: `Il cliente selezionato non esiste nel database (ID cercato: ${parsedClientId}). Ricarica la pagina e riprova.` 
      });
    }
    
    console.log(`✅ Cliente trovato: ${client.rows[0].company_name}`);

    const year = new Date().getFullYear();
    const countResult = await dbClient.query('SELECT COUNT(*) FROM quotes WHERE EXTRACT(YEAR FROM quote_date) = $1', [year]);
    const quoteNumber = `RIC-${year}-${String(parseInt(countResult.rows[0].count) + 1).padStart(4, '0')}`;

    let subtotalNet = 0;
    let totalIva = 0;
    
    const preparedLines = lines.map(l => {
      const qty = parseFloat(l.quantity) || 0;
      const price = parseFloat(l.unit_net_price) || 0;
      const vatRate = parseFloat(l.vat_rate) || 22;
      
      const lineNet = qty * price;
      const lineVat = lineNet * (vatRate / 100);
      
      subtotalNet += lineNet;
      totalIva += lineVat;
      
      return { ...l, quantity: qty, unit_net_price: price, vat_rate: vatRate, lineNet, lineVat };
    });

    const totalGross = subtotalNet + totalIva;

    console.log('📝 Inserisco la testata del preventivo...');
    const result = await dbClient.query(`
      INSERT INTO quotes (
        quote_number, client_id, client_company, client_vat, client_address,
        client_email, client_phone, quote_date, valid_until, status,
        subtotal_net, total_taxable, iva_amount, total_gross,
        client_note, internal_note, created_by
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_DATE, $8, 'bozza',
        $9, $9, $10, $11, $12, $13, $14)
      RETURNING id, quote_number
    `, [
      quoteNumber, parsedClientId,
      client.rows[0].company_name, client.rows[0].vat_number, client.rows[0].address,
      client.rows[0].email, client.rows[0].phone,
      valid_until || null,
      Math.round(subtotalNet * 100) / 100, 
      Math.round(totalIva * 100) / 100, 
      Math.round(totalGross * 100) / 100,
      client_note || null, internal_note || null, req.user.id
    ]);

    const quoteId = result.rows[0].id;
    console.log(`✅ Testata inserita con ID: ${quoteId}`);

    for (const line of preparedLines) {
      await dbClient.query(`
        INSERT INTO quote_lines (
          quote_id, product_id, product_code, product_name,
          quantity, unit_net_price, vat_rate, total_net_line, total_gross_line
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      `, [
        quoteId, line.product_id, line.product_code, line.product_name,
        line.quantity, line.unit_net_price, line.vat_rate,
        Math.round(line.lineNet * 100) / 100, Math.round((line.lineNet + line.lineVat) * 100) / 100
      ]);
    }

    await dbClient.query('COMMIT');
    console.log('🎉 Preventivo salvato con successo!');
    res.json({ success: true, message: 'Preventivo creato', quote: result.rows[0] });

  } catch (error) {
    await dbClient.query('ROLLBACK');
    console.error('❌ ERRORE CRITICO nel salvataggio del preventivo:');
    console.error('Messaggio:', error.message);
    console.error('Dettaglio:', error.detail);
    console.error('Codice errore:', error.code);
    
    if (error.code === '23503') {
       return res.status(400).json({ success: false, message: 'Violazione chiave esterna: il cliente o l\'articolo non esiste.' });
    }
    res.status(500).json({ success: false, error: error.message });
  } finally {
    dbClient.release();
  }
});

// POST /api/quotes/:id/authorize
router.post('/:id/authorize', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const quote = (await pool.query('SELECT * FROM quotes WHERE id = $1 AND deleted_at IS NULL', [id])).rows[0];
    if (!quote) return res.status(404).json({ success: false, message: 'Richiesta non trovata' });
    if (quote.order_id) return res.status(400).json({ success: false, message: 'Ordine già autorizzato' });

    const year = new Date().getFullYear();
    const countResult = await pool.query('SELECT COUNT(*) FROM orders WHERE EXTRACT(YEAR FROM order_date) = $1', [year]);
    const orderNumber = `ORD-${year}-${String(parseInt(countResult.rows[0].count) + 1).padStart(4, '0')}`;

    const orderResult = await pool.query(`
      INSERT INTO orders (
        order_number, client_id, order_date, status, shipping_address, billing_address,
        subtotal, iva, total, total_gross, quote_id, sales_user_id, created_by,
        authorized_by, authorized_at, stock_deducted, ddt_generated, invoice_generated
      ) VALUES ($1, $2, CURRENT_DATE, 'confermato', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW(), FALSE, FALSE, FALSE)
      RETURNING id, order_number
    `, [
      orderNumber, quote.client_id, quote.client_address, quote.client_address,
      quote.subtotal_net, quote.iva_amount, quote.total_gross, quote.total_gross,
      id, req.user.id, req.user.id, req.user.id
    ]);

    const orderId = orderResult.rows[0].id;
    const lines = await pool.query('SELECT * FROM quote_lines WHERE quote_id = $1', [id]);
    for (const line of lines.rows) {
      await pool.query(`
        INSERT INTO order_lines (
          order_id, product_id, product_code, product_name, quantity_ordered,
          unit_price, unit_net_price, vat_rate, total_net_line, total_gross_line, shipment_status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'da_spedire')
      `, [
        orderId, line.product_id, line.product_code, line.product_name,
        line.quantity, line.unit_net_price, line.unit_net_price,
        line.vat_rate, line.total_net_line, line.total_gross_line
      ]);
    }

    await pool.query(`UPDATE quotes SET status = 'convertito', order_id = $1, approved_by = $2, approved_at = NOW() WHERE id = $3`, [orderId, req.user.id, id]);
    res.json({ success: true, message: 'Ordine autorizzato', order: { id: orderId, order_number: orderNumber } });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/quotes/:id/generate-invoice
router.post('/:id/generate-invoice', authenticate, isAdmin, async (req, res) => {
  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');
    const { id } = req.params;
    const quote = (await dbClient.query('SELECT * FROM quotes WHERE id = $1 AND deleted_at IS NULL', [id])).rows[0];
    if (!quote) { await dbClient.query('ROLLBACK'); return res.status(404).json({ success: false, message: 'Preventivo non trovato' }); }
    if (quote.invoice_id) { await dbClient.query('ROLLBACK'); return res.status(400).json({ success: false, message: 'Fattura già generata' }); }

    const year = new Date().getFullYear();
    const countResult = await dbClient.query('SELECT COUNT(*) FROM invoices WHERE EXTRACT(YEAR FROM invoice_date) = $1', [year]);
    const invoiceNumber = `FATT-${year}-${String(parseInt(countResult.rows[0].count) + 1).padStart(4, '0')}`;

    const invoiceResult = await dbClient.query(`
      INSERT INTO invoices (
        invoice_number, invoice_date, due_date, client_id, client_company, client_vat, client_address,
        client_email, client_phone, quote_id, subtotal_net, total_taxable, iva_amount, total_gross,
        payment_status, status, created_by
      ) VALUES ($1, CURRENT_DATE, CURRENT_DATE + INTERVAL '30 days',
        $2, $3, $4, $5, $6, $7, $8, $9, $9, $10, $11, 'da_pagare', 'emessa', $12)
      RETURNING id, invoice_number
    `, [
      invoiceNumber, quote.client_id, quote.client_company, quote.client_vat, quote.client_address,
      quote.client_email, quote.client_phone, id, quote.subtotal_net, quote.iva_amount, quote.total_gross, req.user.id
    ]);

    const invoiceId = invoiceResult.rows[0].id;
    const lines = (await dbClient.query('SELECT * FROM quote_lines WHERE quote_id = $1', [id])).rows;
    for (const line of lines) {
      await dbClient.query(`
        INSERT INTO invoice_lines (
          invoice_id, product_id, product_code, product_name, product_description,
          quantity, unit_net_price, vat_rate, discount_percent, total_net_line, total_gross_line
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      `, [
        invoiceId, line.product_id, line.product_code, line.product_name, line.product_description,
        line.quantity, line.unit_net_price, line.vat_rate, line.discount_percent, line.total_net_line, line.total_gross_line
      ]);
    }

    await dbClient.query(`UPDATE quotes SET status = 'fatturato', invoice_id = $1, approved_by = $2, approved_at = NOW() WHERE id = $3`, [invoiceId, req.user.id, id]);
    await dbClient.query('COMMIT');
    res.json({ success: true, message: 'Fattura generata', invoice: { id: invoiceId, invoice_number: invoiceNumber } });
  } catch (error) {
    await dbClient.query('ROLLBACK');
    res.status(500).json({ success: false, error: error.message });
  } finally {
    dbClient.release();
  }
});

// GET /api/quotes/:id/pdf-data
router.get('/:id/pdf-data', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const quote = await pool.query('SELECT * FROM quotes WHERE id = $1 AND deleted_at IS NULL', [id]);
    if (quote.rowCount === 0) return res.status(404).json({ success: false, message: 'Preventivo non trovato' });
    const lines = await pool.query('SELECT * FROM quote_lines WHERE quote_id = $1 ORDER BY id', [id]);
    let client = null;
    if (quote.rows[0].client_id) {
      const c = await pool.query('SELECT * FROM clients WHERE id = $1', [quote.rows[0].client_id]);
      if (c.rowCount > 0) client = c.rows[0];
    }
    const settingsRes = await pool.query(`SELECT key, value FROM settings WHERE key IN ('company_name', 'company_vat', 'company_address', 'company_email', 'company_phone', 'company_logo_url')`);
    const company = {};
    settingsRes.rows.forEach((r) => { company[r.key] = r.value; });
    res.json({ success: true, quote: quote.rows[0], lines: lines.rows, client, company });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// DELETE /api/quotes/:id
router.delete('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query('UPDATE quotes SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id', [id]);
    if (result.rowCount === 0) return res.status(404).json({ success: false, message: 'Preventivo non trovato' });
    res.json({ success: true, message: 'Preventivo spostato nel cestino' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;