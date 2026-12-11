// routes/purchaseInvoices.js
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

// GET /api/purchase-invoices - Lista fatture acquisti
router.get('/', authenticate, isAdmin, async (req, res) => {
  try {
    const { supplier_id, from_date, to_date, payment_status } = req.query;
    let query = `
      SELECT
        pi.*,
        s.name AS supplier_name,
        COUNT(pil.id) AS lines_count
      FROM purchase_invoices pi
      LEFT JOIN suppliers s ON s.id = pi.supplier_id
      LEFT JOIN purchase_invoice_lines pil ON pil.invoice_id = pi.id
      WHERE pi.deleted_at IS NULL
    `;
    const params = [];
    if (supplier_id) {
      params.push(supplier_id);
      query += ` AND pi.supplier_id = $${params.length}`;
    }
    if (from_date) {
      params.push(from_date);
      query += ` AND pi.invoice_date >= $${params.length}`;
    }
    if (to_date) {
      params.push(to_date);
      query += ` AND pi.invoice_date <= $${params.length}`;
    }
    if (payment_status) {
      params.push(payment_status);
      query += ` AND pi.payment_status = $${params.length}`;
    }
    query += ` GROUP BY pi.id, s.name ORDER BY pi.invoice_date DESC, pi.id DESC`;
    const result = await pool.query(query, params);
    res.json({ success: true, invoices: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ✅ GET /next-number - Prossimo numero fattura per anno
router.get('/next-number', authenticate, isAdmin, async (req, res) => {
  try {
    const { date } = req.query;
    const referenceDate = date ? new Date(date) : new Date();
    const year = referenceDate.getFullYear();
    
    const countResult = await pool.query(
      `SELECT COUNT(*) FROM purchase_invoices 
       WHERE EXTRACT(YEAR FROM invoice_date) = $1 AND deleted_at IS NULL`,
      [year]
    );
    const nextNumber = parseInt(countResult.rows[0].count) + 1;
    const formattedNumber = `FATT/${year}/${String(nextNumber).padStart(3, '0')}`;
    res.json({ success: true, next_number: formattedNumber });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/purchase-invoices/:id - Dettaglio fattura
router.get('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const invoice = await pool.query('SELECT * FROM purchase_invoices WHERE id = $1 AND deleted_at IS NULL', [id]);
    if (invoice.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Fattura non trovata' });
    }
    const lines = await pool.query('SELECT * FROM purchase_invoice_lines WHERE invoice_id = $1 ORDER BY id', [id]);
    res.json({ success: true, invoice: invoice.rows[0], lines: lines.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/purchase-invoices - Crea fattura acquisto
router.post('/', authenticate, isAdmin, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const {
      invoice_number, internal_number, invoice_date, due_date, supplier_id,
      transport_amount, transport_vat_rate, notes, lines,
    } = req.body;

    // ✅ Verifica che il numero fattura non esista già
    if (invoice_number) {
      const existingInvoice = await client.query(
        'SELECT id FROM purchase_invoices WHERE invoice_number = $1 AND deleted_at IS NULL',
        [invoice_number]
      );
      if (existingInvoice.rows.length > 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'Numero fattura già esistente' });
      }
    }

    // Calcola totali
    let subtotalNet = 0;
    let totalVat = 0;
    for (const line of lines) {
      const qty = parseFloat(line.quantity) || 0;
      const price = parseFloat(line.unit_net_price) || 0;
      const disc = parseFloat(line.discount_percent) || 0;
      const vat = parseFloat(line.vat_rate) || 22;
      const lineNet = qty * price * (1 - disc / 100);
      subtotalNet += lineNet;
      totalVat += lineNet * (vat / 100);
    }

    const transport = parseFloat(transport_amount) || 0;
    const transportVatRate = parseFloat(transport_vat_rate) || 22;
    subtotalNet += transport;
    totalVat += transport * (transportVatRate / 100);

    const totalGross = subtotalNet + totalVat;

    // Inserisci fattura
    const invoiceResult = await client.query(`
      INSERT INTO purchase_invoices (
        invoice_number, internal_number, invoice_date, due_date, supplier_id,
        subtotal_net, iva_amount, total_gross, transport_amount, transport_vat_rate,
        payment_status, notes, loaded_to_inventory
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'da_pagare', $11, FALSE)
      RETURNING id
    `, [
      invoice_number, internal_number, invoice_date, due_date || null, supplier_id,
      Math.round(subtotalNet * 100) / 100,
      Math.round(totalVat * 100) / 100,
      Math.round(totalGross * 100) / 100,
      transport, transportVatRate,
      notes || null,
    ]);

    const invoiceId = invoiceResult.rows[0].id;

    // Inserisci righe
    for (const line of lines) {
      const qty = parseFloat(line.quantity) || 0;
      const price = parseFloat(line.unit_net_price) || 0;
      const disc = parseFloat(line.discount_percent) || 0;
      const vat = parseFloat(line.vat_rate) || 22;
      const lineNet = qty * price * (1 - disc / 100);
      const lineVat = lineNet * (vat / 100);
      const lineGross = lineNet + lineVat;

      await client.query(`
        INSERT INTO purchase_invoice_lines (
          invoice_id, product_id, product_code, product_name,
          quantity, unit_net_price, discount_percent, vat_rate,
          total_net_line, total_gross_line
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      `, [
        invoiceId, line.product_id, line.product_code, line.product_name,
        qty, price, disc, vat,
        Math.round(lineNet * 100) / 100,
        Math.round(lineGross * 100) / 100,
      ]);

      // Aggiorna Landed Cost
      if (line.product_id) {
        await client.query(`
          UPDATE products SET
            supplier_list_price = $1,
            supplier_discount = $2,
            supplier_transport = $3,
            supplier_fees = $4,
            updated_at = NOW()
          WHERE id = $5
        `, [
          price,
          disc,
          transport / lines.length,
          0,
          line.product_id
        ]);
      }
    }

    await client.query('COMMIT');
    res.status(201).json({ success: true, invoice: { id: invoiceId } });

  } catch (error) {
    await client.query('ROLLBACK');
    console.error('ERRORE POST PURCHASE INVOICE:', error.message);
    res.status(500).json({ success: false, error: error.message });
  } finally {
    client.release();
  }
});

// ✅ PUT /api/purchase-invoices/:id - Modifica fattura acquisto (con storno magazzino)
router.put('/:id', authenticate, isAdmin, async (req, res) => {
  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');
    const { id } = req.params;
    const {
      invoice_number, internal_number, invoice_date, due_date, supplier_id,
      transport_amount, transport_vat_rate, notes, lines
    } = req.body;

    // 1. Verifica che la fattura esista e recupera lo stato di caricamento
    const existing = await dbClient.query(
      'SELECT id, loaded_to_inventory FROM purchase_invoices WHERE id = $1 AND deleted_at IS NULL',
      [id]
    );
    if (existing.rowCount === 0) {
      await dbClient.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Fattura non trovata' });
    }

    const wasLoaded = existing.rows[0].loaded_to_inventory;

    // 2. Se la fattura era caricata a magazzino, STORNA le vecchie quantità
    if (wasLoaded) {
      const oldLines = await dbClient.query(
        'SELECT product_id, quantity FROM purchase_invoice_lines WHERE invoice_id = $1 AND product_id IS NOT NULL',
        [id]
      );

      for (const oldLine of oldLines.rows) {
        const oldQty = parseFloat(oldLine.quantity) || 0;
        if (oldQty === 0) continue;

        // Scarica la quantità dal magazzino
        await dbClient.query(
          'UPDATE inventory SET quantity = quantity - $1, last_updated = NOW() WHERE product_id = $2',
          [oldQty, oldLine.product_id]
        );

        // Registra il movimento di rettifica
        await dbClient.query(`
          INSERT INTO inventory_movements (product_id, type, quantity, note, created_at)
          VALUES ($1, 'scarico', $2, $3, NOW())
        `, [oldLine.product_id, -oldQty, `Storno modifica fattura acquisto #${id}`]);
      }
    }

    // 3. Verifica che il numero fattura non sia duplicato (escludendo se stessa)
    if (invoice_number) {
      const duplicate = await dbClient.query(
        'SELECT id FROM purchase_invoices WHERE invoice_number = $1 AND id != $2 AND deleted_at IS NULL',
        [invoice_number, id]
      );
      if (duplicate.rowCount > 0) {
        await dbClient.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'Numero fattura già esistente su un\'altra fattura' });
      }
    }

    // 4. Ricalcola totali
    let subtotalNet = 0;
    let totalVat = 0;
    for (const line of lines) {
      const qty = parseFloat(line.quantity) || 0;
      const price = parseFloat(line.unit_net_price) || 0;
      const disc = parseFloat(line.discount_percent) || 0;
      const vat = parseFloat(line.vat_rate) || 22;
      const lineNet = qty * price * (1 - disc / 100);
      subtotalNet += lineNet;
      totalVat += lineNet * (vat / 100);
    }

    const transport = parseFloat(transport_amount) || 0;
    const transportVatRate = parseFloat(transport_vat_rate) || 22;
    subtotalNet += transport;
    totalVat += transport * (transportVatRate / 100);
    const totalGross = subtotalNet + totalVat;

    // 5. Aggiorna la testata
    await dbClient.query(`
      UPDATE purchase_invoices SET
        invoice_number = $1, internal_number = $2, invoice_date = $3, due_date = $4,
        supplier_id = $5, subtotal_net = $6, iva_amount = $7, total_gross = $8,
        transport_amount = $9, transport_vat_rate = $10, notes = $11, updated_at = NOW()
      WHERE id = $12
    `, [
      invoice_number, internal_number || null, invoice_date, due_date || null, supplier_id,
      Math.round(subtotalNet * 100) / 100,
      Math.round(totalVat * 100) / 100,
      Math.round(totalGross * 100) / 100,
      transport, transportVatRate, notes || null, id
    ]);

    // 6. Elimina le vecchie righe e reinseriscile
    await dbClient.query('DELETE FROM purchase_invoice_lines WHERE invoice_id = $1', [id]);

    for (const line of lines) {
      const qty = parseFloat(line.quantity) || 0;
      const price = parseFloat(line.unit_net_price) || 0;
      const disc = parseFloat(line.discount_percent) || 0;
      const vat = parseFloat(line.vat_rate) || 22;
      const lineNet = qty * price * (1 - disc / 100);
      const lineVat = lineNet * (vat / 100);
      const lineGross = lineNet + lineVat;

      await dbClient.query(`
        INSERT INTO purchase_invoice_lines (
          invoice_id, product_id, product_code, product_name,
          quantity, unit_net_price, discount_percent, vat_rate,
          total_net_line, total_gross_line
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      `, [
        id, line.product_id, line.product_code, line.product_name,
        qty, price, disc, vat,
        Math.round(lineNet * 100) / 100,
        Math.round(lineGross * 100) / 100,
      ]);

      // Aggiorna Landed Cost
      if (line.product_id) {
        await dbClient.query(`
          UPDATE products SET
            supplier_list_price = $1,
            supplier_discount = $2,
            supplier_transport = $3,
            supplier_fees = $4,
            updated_at = NOW()
          WHERE id = $5
        `, [
          price,
          disc,
          transport / lines.length,
          0,
          line.product_id
        ]);

        // 7. Se la fattura era caricata, RICARICA le nuove quantità
        if (wasLoaded) {
          await dbClient.query(
            'UPDATE inventory SET quantity = quantity + $1, last_updated = NOW() WHERE product_id = $2',
            [qty, line.product_id]
          );

          await dbClient.query(`
            INSERT INTO inventory_movements (product_id, type, quantity, note, created_at)
            VALUES ($1, 'carico', $2, $3, NOW())
          `, [line.product_id, qty, `Ricarico modifica fattura acquisto #${id}`]);
        }
      }
    }

    // 8. Aggiorna lo stato loaded_to_inventory (se era caricata, rimane caricata)
    if (wasLoaded) {
      await dbClient.query(
        'UPDATE purchase_invoices SET loaded_to_inventory = TRUE, loaded_at = NOW() WHERE id = $1',
        [id]
      );
    }

    await dbClient.query('COMMIT');
    res.json({ success: true, message: 'Fattura aggiornata e magazzino allineato' });

  } catch (error) {
    await dbClient.query('ROLLBACK');
    console.error('ERRORE PUT PURCHASE INVOICE:', error.message);
    res.status(500).json({ success: false, error: error.message });
  } finally {
    dbClient.release();
  }
});

// ✅ POST /api/purchase-invoices/:id/load-inventory - Carica a magazzino (con verifica)
router.post('/:id/load-inventory', authenticate, isAdmin, async (req, res) => {
  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');
    const { id } = req.params;

    const invoice = await dbClient.query('SELECT * FROM purchase_invoices WHERE id = $1 AND deleted_at IS NULL', [id]);
    if (invoice.rows.length === 0) {
      await dbClient.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Fattura non trovata' });
    }

    // ✅ Se il flag è true, controlla se l'inventory è già stato aggiornato
    if (invoice.rows[0].loaded_to_inventory) {
      const linesCheck = await dbClient.query(`
        SELECT COUNT(*) FROM inventory 
        WHERE product_id IN (SELECT product_id FROM purchase_invoice_lines WHERE invoice_id = $1 AND product_id IS NOT NULL)
      `, [id]);
      
      if (parseInt(linesCheck.rows[0].count) > 0) {
        await dbClient.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'Fattura già caricata a magazzino' });
      }
      
      await dbClient.query('UPDATE purchase_invoices SET loaded_to_inventory = FALSE WHERE id = $1', [id]);
    }

    const lines = await dbClient.query('SELECT * FROM purchase_invoice_lines WHERE invoice_id = $1 ORDER BY id', [id]);

    for (const line of lines.rows) {
      if (!line.product_id) continue;

      const qty = parseFloat(line.quantity) || 0;

      const invCheck = await dbClient.query('SELECT product_id FROM inventory WHERE product_id = $1', [line.product_id]);
      if (invCheck.rowCount > 0) {
        await dbClient.query('UPDATE inventory SET quantity = quantity + $1, last_updated = NOW() WHERE product_id = $2', [qty, line.product_id]);
      } else {
        await dbClient.query('INSERT INTO inventory (product_id, quantity) VALUES ($1, $2)', [line.product_id, qty]);
      }

      await dbClient.query(`
        INSERT INTO inventory_movements (product_id, type, quantity, note, created_at)
        VALUES ($1, 'carico', $2, $3, NOW())
      `, [line.product_id, qty, `Carico da fattura acquisto #${id}`]);

      await dbClient.query('UPDATE purchase_invoice_lines SET loaded_to_inventory = TRUE WHERE id = $1', [line.id]);
    }

    await dbClient.query('UPDATE purchase_invoices SET loaded_to_inventory = TRUE, loaded_at = NOW() WHERE id = $1', [id]);
    await dbClient.query('COMMIT');
    res.json({ success: true, message: 'Articoli caricati a magazzino' });

  } catch (error) {
    await dbClient.query('ROLLBACK');
    console.error('ERRORE LOAD INVENTORY:', error.message);
    res.status(500).json({ success: false, error: error.message });
  } finally {
    dbClient.release();
  }
});

// POST /api/purchase-invoices/:id/pay - Registra pagamento
router.post('/:id/pay', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { amount, payment_date, payment_method } = req.body;

    const invoice = await pool.query('SELECT total_gross, paid_amount FROM purchase_invoices WHERE id = $1 AND deleted_at IS NULL', [id]);
    if (invoice.rows.length === 0) return res.status(404).json({ error: 'Fattura non trovata' });

    const currentPaid = parseFloat(invoice.rows[0].paid_amount) || 0;
    const newPaid = currentPaid + parseFloat(amount);
    const total = parseFloat(invoice.rows[0].total_gross);
    const payment_status = newPaid >= total ? 'pagata' : 'parziale';

    await pool.query('UPDATE purchase_invoices SET paid_amount = $1, payment_status = $2, payment_date = $3, updated_at = NOW() WHERE id = $4', [newPaid, payment_status, payment_date || new Date().toISOString().split('T')[0], id]);

    res.json({ success: true, message: 'Pagamento registrato' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// DELETE /api/purchase-invoices/:id
router.delete('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query('UPDATE purchase_invoices SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id', [req.params.id]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'Fattura non trovata' });
    res.json({ success: true, message: 'Fattura spostata nel cestino' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ✅ GET /api/purchase-invoices/:id/pdf-data
router.get('/:id/pdf-data', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    
    const invoice = await pool.query('SELECT * FROM purchase_invoices WHERE id = $1 AND deleted_at IS NULL', [id]);
    if (invoice.rows.length === 0) return res.status(404).json({ error: 'Fattura non trovata' });
    
    const lines = await pool.query('SELECT * FROM purchase_invoice_lines WHERE invoice_id = $1 ORDER BY id', [id]);
    const supplier = await pool.query('SELECT * FROM suppliers WHERE id = $1', [invoice.rows[0].supplier_id]);

    // ✅ Recupera i dati aziendali da settings
    const settingsRes = await pool.query(`
      SELECT key, value FROM settings 
      WHERE key IN ('company_name', 'company_vat', 'company_address', 'company_email', 'company_phone', 'company_logo_url')
    `);
    const company = {};
    settingsRes.rows.forEach((r) => { company[r.key] = r.value; });

    res.json({
      success: true,
      invoice: invoice.rows[0],
      lines: lines.rows,
      supplier: supplier.rows[0],
      company, // ✅ Ora il frontend ha sempre i dati aziendali
    });
  } catch (error) {
    console.error('ERRORE PDF-DATA PURCHASE:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;