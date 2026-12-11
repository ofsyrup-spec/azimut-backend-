// routes/orders.js
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

// GET /api/orders - esclude cestinati
router.get('/', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT o.id, o.order_number, o.order_date, o.delivery_date,
        o.status, o.shipment_status, o.total_gross,
        o.stock_deducted, o.ddt_generated, o.invoice_generated,
        c.company_name AS client_name
      FROM orders o
      LEFT JOIN clients c ON c.id = o.client_id
      WHERE o.deleted_at IS NULL
      ORDER BY o.order_date DESC, o.id DESC
      LIMIT 100
    `);
    res.json({ success: true, orders: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/orders/:id
router.get('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const order = await pool.query(
      'SELECT * FROM orders WHERE id = $1 AND deleted_at IS NULL',
      [id]
    );
    if (order.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Ordine non trovato' });
    }
    const lines = await pool.query('SELECT * FROM order_lines WHERE order_id = $1 ORDER BY id', [id]);
    res.json({ success: true, order: order.rows[0], lines: lines.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/orders/quick - Crea ordine rapido da scansione barcode
router.post('/quick', authenticate, isAdmin, async (req, res) => {
  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');
    const { client_id, lines } = req.body;

    if (!client_id || !lines || lines.length === 0) {
      await dbClient.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Cliente e articoli obbligatori' });
    }

    const year = new Date().getFullYear();
    const countResult = await dbClient.query(
      'SELECT COUNT(*) FROM orders WHERE EXTRACT(YEAR FROM order_date) = $1',
      [year]
    );
    const orderNumber = `ORD-${year}-${String(parseInt(countResult.rows[0].count) + 1).padStart(4, '0')}`;

    let subtotalNet = 0;
    let totalIva = 0;
    for (const line of lines) {
      const lineNet = parseFloat(line.unit_price) * parseFloat(line.quantity);
      subtotalNet += lineNet;
      totalIva += lineNet * (parseFloat(line.vat_rate) / 100);
    }
    const totalGross = subtotalNet + totalIva;

    const clientRes = await dbClient.query('SELECT address FROM clients WHERE id = $1', [client_id]);
    const shippingAddress = clientRes.rows[0]?.address || '';

    const orderResult = await dbClient.query(`
      INSERT INTO orders (
        order_number, client_id, order_date, status, shipping_address, billing_address,
        subtotal, iva, total, total_gross, created_by
      ) VALUES ($1, $2, CURRENT_DATE, 'confermato', $3, $3, $4, $5, $6, $7, $8)
      RETURNING id, order_number
    `, [
      orderNumber, client_id, shippingAddress,
      Math.round(subtotalNet * 100) / 100,
      Math.round(totalIva * 100) / 100,
      Math.round(totalGross * 100) / 100,
      Math.round(totalGross * 100) / 100,
      req.user.id
    ]);

    const orderId = orderResult.rows[0].id;

    for (const line of lines) {
      const lineNet = parseFloat(line.unit_price) * parseFloat(line.quantity);
      const lineIva = lineNet * (parseFloat(line.vat_rate) / 100);
      const lineGross = lineNet + lineIva;

      await dbClient.query(`
        INSERT INTO order_lines (
          order_id, product_id, product_code, product_name,
          quantity_ordered, unit_price, unit_net_price, vat_rate,
          total_net_line, total_gross_line, shipment_status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'da_spedire')
      `, [
        orderId, line.product_id, line.product_code, line.product_name,
        parseFloat(line.quantity), parseFloat(line.unit_price), parseFloat(line.unit_price),
        parseFloat(line.vat_rate),
        Math.round(lineNet * 100) / 100,
        Math.round(lineGross * 100) / 100
      ]);
    }

    try {
      const admins = await dbClient.query(`SELECT id FROM users WHERE role IN ('admin', 'operatore') AND is_active = TRUE`);
      for (const adm of admins.rows) {
        await dbClient.query(`INSERT INTO notifications (user_id, type, title, message, link, is_read) VALUES ($1, $2, $3, $4, $5, FALSE)`, [
          adm.id, 'order', 'Nuovo ordine rapido',
          `Ordine ${orderNumber} da scansione barcode (€ ${Math.round(totalGross * 100) / 100})`,
          '/admin/ordini-clienti'
        ]);
      }
    } catch (notifErr) { console.error('⚠️ Errore notifica:', notifErr.message); }

    await dbClient.query('COMMIT');
    res.json({
      success: true,
      message: 'Ordine creato con successo',
      order: { id: orderId, order_number: orderNumber, total_gross: Math.round(totalGross * 100) / 100 }
    });
  } catch (error) {
    await dbClient.query('ROLLBACK');
    console.error('[POST /orders/quick]', error.message);
    res.status(500).json({ success: false, error: error.message });
  } finally {
    dbClient.release();
  }
});

// ✅ POST /api/orders/:id/deduct-stock - Scarica dal magazzino (confronto numerico)
router.post('/:id/deduct-stock', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const order = (await pool.query(
      'SELECT * FROM orders WHERE id = $1 AND deleted_at IS NULL',
      [id]
    )).rows[0];
    if (!order) {
      return res.status(404).json({ success: false, message: 'Ordine non trovato' });
    }

    if (order.stock_deducted) {
      return res.status(400).json({ success: false, message: 'Magazzino già scaricato' });
    }

    const lines = (await pool.query('SELECT * FROM order_lines WHERE order_id = $1', [id])).rows;

    // ✅ Verifica disponibilità con confronto numerico
    for (const line of lines) {
      const inventory = (await pool.query(
        'SELECT quantity FROM inventory WHERE product_id = $1',
        [line.product_id]
      )).rows[0];

      const availableQty = parseFloat(inventory?.quantity || 0);
      const requestedQty = parseFloat(line.quantity_ordered || 0);

      if (!inventory || availableQty < requestedQty) {
        return res.status(400).json({
          success: false,
          message: `Giacenza insufficiente per ${line.product_code}. Disponibili: ${availableQty}, richiesti: ${requestedQty}`
        });
      }
    }

    // ✅ Scarica con valori numerici
    for (const line of lines) {
      const requestedQty = parseFloat(line.quantity_ordered || 0);

      await pool.query(`
        UPDATE inventory SET quantity = quantity - $1, last_updated = NOW()
        WHERE product_id = $2
      `, [requestedQty, line.product_id]);

      await pool.query(`
        INSERT INTO inventory_movements (
          product_id, type, quantity, motivo, riferimento, operator_id, operator_name
        ) VALUES ($1, 'scarico', $2, 'ordine cliente', $3, $4, $5)
      `, [line.product_id, -requestedQty, order.order_number, req.user.id, req.user.email]);
    }

    await pool.query(`
      UPDATE orders SET
        stock_deducted = TRUE,
        stock_deducted_at = NOW(),
        stock_deducted_by = $1,
        updated_at = NOW()
      WHERE id = $2
    `, [req.user.id, id]);

    res.json({
      success: true,
      message: `Magazzino scaricato per ${lines.length} prodotti`
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/orders/:id/generate-ddt - Genera DDT
router.post('/:id/generate-ddt', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const order = (await pool.query(
      'SELECT * FROM orders WHERE id = $1 AND deleted_at IS NULL',
      [id]
    )).rows[0];
    if (!order) {
      return res.status(404).json({ success: false, message: 'Ordine non trovato' });
    }

    if (!order.stock_deducted) {
      return res.status(400).json({ success: false, message: 'Scarica prima il magazzino' });
    }

    if (order.ddt_generated) {
      return res.status(400).json({ success: false, message: 'DDT già generato' });
    }

    const year = new Date().getFullYear();
    const ddtNumber = `DDT-${year}-${String(order.id).padStart(4, '0')}/1`;

    const client = (await pool.query('SELECT * FROM clients WHERE id = $1', [order.client_id])).rows[0];

    const ddtResult = await pool.query(`
      INSERT INTO ddt (
        ddt_number, ddt_date, order_id, client_id,
        sender_name, sender_address, sender_vat,
        recipient_name, recipient_address, recipient_vat,
        shipment_number, shipment_type, total_quantity,
        transport_reason, appearance, port, status, created_by
      ) VALUES ($1, CURRENT_DATE, $2, $3,
        'Azienda Srl', 'Via delle Officine 12, 20100 Milano', 'IT12345678901',
        $4, $5, $6,
        1, 'completa', $7,
        'Vendita', 'Colli', 'Franco destino', 'emesso', $8)
      RETURNING id, ddt_number
    `, [
      ddtNumber, id, order.client_id,
      client.company_name, client.address, client.vat_number,
      order.total_gross, req.user.id
    ]);

    const ddtId = ddtResult.rows[0].id;

    const lines = (await pool.query('SELECT * FROM order_lines WHERE order_id = $1', [id])).rows;
    for (const line of lines) {
      await pool.query(`
        INSERT INTO ddt_lines (ddt_id, product_id, product_code, product_name, quantity, unit)
        VALUES ($1, $2, $3, $4, $5, 'pz')
      `, [ddtId, line.product_id, line.product_code, line.product_name, line.quantity_ordered]);
    }

    await pool.query(`
      UPDATE orders SET ddt_id = $1, ddt_generated = TRUE
      WHERE id = $2
    `, [ddtId, id]);

    res.json({
      success: true,
      message: 'DDT generato',
      ddt: { id: ddtId, ddt_number: ddtNumber }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/orders/:id/generate-invoice - Genera Fattura
router.post('/:id/generate-invoice', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const order = (await pool.query(
      'SELECT * FROM orders WHERE id = $1 AND deleted_at IS NULL',
      [id]
    )).rows[0];
    if (!order) {
      return res.status(404).json({ success: false, message: 'Ordine non trovato' });
    }

    if (!order.stock_deducted) {
      return res.status(400).json({ success: false, message: 'Scarica prima il magazzino' });
    }

    if (order.invoice_generated) {
      return res.status(400).json({ success: false, message: 'Fattura già generata' });
    }

    const year = new Date().getFullYear();
    const countResult = await pool.query(
      'SELECT COUNT(*) FROM invoices WHERE EXTRACT(YEAR FROM invoice_date) = $1',
      [year]
    );
    const invoiceNumber = `FATT-${year}-${String(parseInt(countResult.rows[0].count) + 1).padStart(4, '0')}`;

    const client = (await pool.query('SELECT * FROM clients WHERE id = $1', [order.client_id])).rows[0];

    const invoiceResult = await pool.query(`
      INSERT INTO invoices (
        invoice_number, invoice_date, due_date,
        client_id, client_company, client_vat, client_address,
        client_email, client_phone,
        order_id, subtotal_net, iva_amount, total_gross,
        payment_status, status, created_by
      ) VALUES ($1, CURRENT_DATE, CURRENT_DATE + INTERVAL '30 days',
        $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11,
        'da_pagare', 'emessa', $12)
      RETURNING id, invoice_number
    `, [
      invoiceNumber, order.client_id,
      client.company_name, client.vat_number, client.address,
      client.email, client.phone,
      id, order.subtotal, order.iva, order.total_gross,
      req.user.id
    ]);

    const invoiceId = invoiceResult.rows[0].id;

    const lines = (await pool.query('SELECT * FROM order_lines WHERE order_id = $1', [id])).rows;
    for (const line of lines) {
      await pool.query(`
        INSERT INTO invoice_lines (
          invoice_id, product_id, product_code, product_name,
          quantity, unit_net_price, vat_rate,
          total_net_line, total_gross_line
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      `, [
        invoiceId, line.product_id, line.product_code, line.product_name,
        line.quantity_ordered, line.unit_net_price, line.vat_rate,
        line.total_net_line, line.total_gross_line
      ]);
    }

    await pool.query(`
      UPDATE orders SET
        invoice_id = $1, invoice_generated = TRUE,
        status = 'fatturato', completed_at = NOW()
      WHERE id = $2
    `, [invoiceId, id]);

    res.json({
      success: true,
      message: 'Fattura generata',
      invoice: { id: invoiceId, invoice_number: invoiceNumber }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// DELETE /api/orders/:id - Soft delete (va nel cestino)
router.delete('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const result = await pool.query(`
      UPDATE orders SET deleted_at = NOW()
      WHERE id = $1 AND deleted_at IS NULL
      RETURNING id
    `, [id]);

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Ordine non trovato' });
    }

    res.json({ success: true, message: 'Ordine spostato nel cestino' });

  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;