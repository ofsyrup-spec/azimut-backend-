// routes/supplierOrders.js
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

// Helper
const toNull = (v) => {
  if (v === undefined || v === null) return null;
  if (typeof v === 'string' && v.trim() === '') return null;
  return v;
};

const toInt = (v) => {
  const n = toNull(v);
  if (n === null) return null;
  const parsed = parseInt(n, 10);
  return isNaN(parsed) ? null : parsed;
};

const toFloat = (v) => {
  const n = toNull(v);
  if (n === null) return null;
  const parsed = parseFloat(n);
  return isNaN(parsed) ? null : parsed;
};

// ============================================================
// GET /api/supplier-orders - Lista ordini fornitore
// ============================================================
router.get('/', authenticate, isAdmin, async (req, res) => {
  try {
    const { supplier_id, status, from_date, to_date, search } = req.query;

    let query = `
      SELECT
        so.id, so.order_number, so.order_date, so.expected_date,
        so.supplier_id, so.supplier_name, so.supplier_vat,
        so.subtotal_net, so.iva_amount, so.total_gross,
        so.status, so.loaded_to_inventory, so.loaded_at, so.sent_at,
        so.created_at,
        COUNT(sol.id) AS lines_count
      FROM supplier_orders so
      LEFT JOIN supplier_order_lines sol ON sol.order_id = so.id
      WHERE so.deleted_at IS NULL
    `;

    const params = [];

    if (supplier_id) {
      params.push(supplier_id);
      query += ` AND so.supplier_id = $${params.length}`;
    }

    if (status) {
      params.push(status);
      query += ` AND so.status = $${params.length}`;
    }

    if (from_date) {
      params.push(from_date);
      query += ` AND so.order_date >= $${params.length}`;
    }

    if (to_date) {
      params.push(to_date);
      query += ` AND so.order_date <= $${params.length}`;
    }

    if (search) {
      params.push(`%${search}%`);
      query += ` AND (so.order_number ILIKE $${params.length} OR so.supplier_name ILIKE $${params.length})`;
    }

    query += ` GROUP BY so.id ORDER BY so.order_date DESC, so.id DESC LIMIT 200`;

    const result = await pool.query(query, params);

    res.json({ success: true, orders: result.rows });
  } catch (error) {
    console.error('[GET /supplier-orders]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/supplier-orders/:id/pdf-data - Dati per PDF/Stampa
// (deve stare PRIMA di GET /:id)
// ============================================================
router.get('/:id/pdf-data', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const order = await pool.query(
      'SELECT * FROM supplier_orders WHERE id = $1 AND deleted_at IS NULL',
      [id]
    );

    if (order.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Ordine non trovato' });
    }

    const lines = await pool.query(
      'SELECT * FROM supplier_order_lines WHERE order_id = $1 ORDER BY id',
      [id]
    );

    // Fornitore (dati extra per il PDF)
    let supplier = null;
    if (order.rows[0].supplier_id) {
      const sup = await pool.query(
        'SELECT name, vat_number, address, email, phone FROM suppliers WHERE id = $1',
        [order.rows[0].supplier_id]
      );
      if (sup.rowCount > 0) supplier = sup.rows[0];
    }

    // Dati azienda da settings
    const settingsRes = await pool.query(`
      SELECT key, value FROM settings
      WHERE key IN ('company_name', 'company_vat', 'company_address', 'company_email', 'company_phone', 'company_logo_url')
    `);
    const company = {};
    settingsRes.rows.forEach((r) => { company[r.key] = r.value; });

    res.json({
      success: true,
      order: order.rows[0],
      lines: lines.rows,
      supplier,
      company,
    });
  } catch (error) {
    console.error('[GET /supplier-orders/:id/pdf-data]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/supplier-orders/:id - Dettaglio
// ============================================================
router.get('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const order = await pool.query(
      'SELECT * FROM supplier_orders WHERE id = $1 AND deleted_at IS NULL',
      [id]
    );

    if (order.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Ordine non trovato' });
    }

    const lines = await pool.query(
      'SELECT * FROM supplier_order_lines WHERE order_id = $1 ORDER BY id',
      [id]
    );

    res.json({
      success: true,
      order: order.rows[0],
      lines: lines.rows,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/supplier-orders - Crea ordine
// ============================================================
router.post('/', authenticate, isAdmin, async (req, res) => {
  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');

    const {
      order_number,
      order_date,
      expected_date,
      supplier_id,
      transport_amount,
      transport_vat_rate,
      notes,
      internal_notes,
      lines,
    } = req.body;

    console.log('[POST /supplier-orders] Body:', {
      order_number,
      supplier_id,
      lines_count: lines?.length || 0,
    });

    // Validazioni
    if (!supplier_id) {
      await dbClient.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Fornitore obbligatorio' });
    }

    if (!lines || lines.length === 0) {
      await dbClient.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Inserisci almeno una riga' });
    }

    // Recupera fornitore
    const supplier = await dbClient.query(
      'SELECT name, vat_number, address FROM suppliers WHERE id = $1',
      [supplier_id]
    );

    if (supplier.rowCount === 0) {
      await dbClient.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Fornitore non trovato' });
    }

    const s = supplier.rows[0];

    // Genera numero ordine
    let finalNumber = toNull(order_number);
    if (!finalNumber) {
      const year = new Date().getFullYear();
      const countResult = await dbClient.query(
        'SELECT COUNT(*) FROM supplier_orders WHERE EXTRACT(YEAR FROM order_date) = $1',
        [year]
      );
      finalNumber = `OF-${year}-${String(parseInt(countResult.rows[0].count) + 1).padStart(4, '0')}`;
    }

    // Calcola totali
    let subtotalNet = 0;
    let ivaAmount = 0;

    const preparedLines = lines.map((l) => {
      const qty = parseFloat(l.quantity) || 0;
      const unitPrice = parseFloat(l.unit_net_price) || 0;
      const vatRate = parseFloat(l.vat_rate) || 22;
      const discountPct = parseFloat(l.discount_percent) || 0;

      const lineNet = qty * unitPrice * (1 - discountPct / 100);
      const lineVat = lineNet * (vatRate / 100);
      const lineGross = lineNet + lineVat;

      subtotalNet += lineNet;
      ivaAmount += lineVat;

      return {
        ...l,
        quantity: qty,
        unit_net_price: unitPrice,
        vat_rate: vatRate,
        discount_percent: discountPct,
        total_net_line: Math.round(lineNet * 100) / 100,
        total_gross_line: Math.round(lineGross * 100) / 100,
      };
    });

    // Trasporto
    const transportAmt = parseFloat(transport_amount) || 0;
    const transportVatRate = parseFloat(transport_vat_rate) || 22;
    const transportVat = transportAmt * (transportVatRate / 100);

    subtotalNet += transportAmt;
    ivaAmount += transportVat;

    const totalTaxable = subtotalNet;
    const totalGross = subtotalNet + ivaAmount;

    // Inserisci ordine
    const orderResult = await dbClient.query(`
      INSERT INTO supplier_orders (
        order_number, order_date, expected_date,
        supplier_id, supplier_name, supplier_vat, supplier_address,
        subtotal_net, transport_amount, transport_vat_rate, transport_vat_amount,
        total_taxable, iva_amount, total_gross,
        status, notes, internal_notes, created_by
      ) VALUES (
        $1, $2, $3,
        $4, $5, $6, $7,
        $8, $9, $10, $11,
        $12, $13, $14,
        'bozza', $15, $16, $17
      )
      RETURNING id, order_number
    `, [
      finalNumber,
      order_date || new Date().toISOString().split('T')[0],
      toNull(expected_date),
      supplier_id, s.name, s.vat_number, s.address,
      Math.round(subtotalNet * 100) / 100,
      Math.round(transportAmt * 100) / 100,
      transportVatRate,
      Math.round(transportVat * 100) / 100,
      Math.round(totalTaxable * 100) / 100,
      Math.round(ivaAmount * 100) / 100,
      Math.round(totalGross * 100) / 100,
      toNull(notes),
      toNull(internal_notes),
      req.user.id,
    ]);

    const orderId = orderResult.rows[0].id;

    // Inserisci righe
    for (const line of preparedLines) {
      let productId = toInt(line.product_id);
      if (!productId && line.product_code) {
        const found = await dbClient.query(
          'SELECT id FROM products WHERE code = $1 LIMIT 1',
          [line.product_code]
        );
        if (found.rowCount > 0) productId = found.rows[0].id;
      }

      await dbClient.query(`
        INSERT INTO supplier_order_lines (
          order_id, product_id, product_code, product_name, product_description,
          quantity, quantity_received,
          unit_net_price, discount_percent, vat_rate,
          total_net_line, total_gross_line, note
        ) VALUES ($1, $2, $3, $4, $5, $6, 0, $7, $8, $9, $10, $11, $12)
      `, [
        orderId,
        productId,
        toNull(line.product_code),
        toNull(line.product_name),
        toNull(line.product_description),
        line.quantity,
        line.unit_net_price,
        line.discount_percent,
        line.vat_rate,
        line.total_net_line,
        line.total_gross_line,
        toNull(line.note),
      ]);
    }

    await dbClient.query('COMMIT');

    res.json({
      success: true,
      message: 'Ordine fornitore creato',
      order: {
        id: orderId,
        order_number: orderResult.rows[0].order_number,
      },
    });
  } catch (error) {
    await dbClient.query('ROLLBACK');
    console.error('[POST /supplier-orders] ERRORE:', error.message);
    console.error('  Detail:', error.detail);
    res.status(500).json({
      success: false,
      error: error.message,
      detail: error.detail || null,
    });
  } finally {
    dbClient.release();
  }
});

// ============================================================
// PUT /api/supplier-orders/:id - Modifica
// ============================================================
router.put('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const {
      order_number,
      order_date,
      expected_date,
      notes,
      internal_notes,
      status,
    } = req.body;

    const result = await pool.query(`
      UPDATE supplier_orders SET
        order_number = COALESCE($1, order_number),
        order_date = COALESCE($2, order_date),
        expected_date = COALESCE($3, expected_date),
        notes = COALESCE($4, notes),
        internal_notes = COALESCE($5, internal_notes),
        status = COALESCE($6, status),
        updated_at = NOW()
      WHERE id = $7 AND deleted_at IS NULL
      RETURNING id
    `, [
      toNull(order_number),
      toNull(order_date),
      toNull(expected_date),
      toNull(notes),
      toNull(internal_notes),
      toNull(status),
      id,
    ]);

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Ordine non trovato' });
    }

    res.json({ success: true, message: 'Ordine aggiornato' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/supplier-orders/:id/send - Segna come inviato
// ============================================================
router.post('/:id/send', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const result = await pool.query(`
      UPDATE supplier_orders SET
        status = 'inviato',
        sent_at = NOW(),
        updated_at = NOW()
      WHERE id = $1 AND status = 'bozza' AND deleted_at IS NULL
      RETURNING id
    `, [id]);

    if (result.rowCount === 0) {
      return res.status(400).json({ success: false, message: 'Ordine non trovato o già inviato' });
    }

    res.json({ success: true, message: 'Ordine inviato al fornitore' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/supplier-orders/:id/load-inventory
// Carica merce a magazzino
// ============================================================
router.post('/:id/load-inventory', authenticate, isAdmin, async (req, res) => {
  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');

    const { id } = req.params;

    const order = await dbClient.query(
      'SELECT * FROM supplier_orders WHERE id = $1 AND deleted_at IS NULL',
      [id]
    );

    if (order.rowCount === 0) {
      await dbClient.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Ordine non trovato' });
    }

    if (order.rows[0].loaded_to_inventory) {
      await dbClient.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Magazzino già caricato' });
    }

    const lines = await dbClient.query(
      'SELECT * FROM supplier_order_lines WHERE order_id = $1',
      [id]
    );

    let loadedCount = 0;
    let skippedCount = 0;

    for (const line of lines.rows) {
      if (!line.product_id) {
        skippedCount++;
        continue;
      }

      await dbClient.query(`
        INSERT INTO inventory (product_id, quantity, min_stock, max_stock, last_updated)
        VALUES ($1, $2, 0, 100, NOW())
        ON CONFLICT (product_id) DO UPDATE SET
          quantity = inventory.quantity + $2,
          last_updated = NOW()
      `, [line.product_id, line.quantity]);

      await dbClient.query(`
        INSERT INTO inventory_movements (
          product_id, type, quantity, motivo, riferimento, operator_id
        ) VALUES ($1, 'carico', $2, 'ordine fornitore', $3, $4)
      `, [
        line.product_id,
        line.quantity,
        order.rows[0].order_number,
        req.user.id,
      ]);

      await dbClient.query(`
        UPDATE supplier_order_lines SET
          loaded_to_inventory = TRUE,
          quantity_received = quantity
        WHERE id = $1
      `, [line.id]);

      loadedCount++;
    }

    await dbClient.query(`
      UPDATE supplier_orders SET
        loaded_to_inventory = TRUE,
        loaded_at = NOW(),
        status = 'ricevuto',
        updated_at = NOW()
      WHERE id = $1
    `, [id]);

    await dbClient.query('COMMIT');

    res.json({
      success: true,
      message: `Magazzino caricato: ${loadedCount} righe${skippedCount > 0 ? `, ${skippedCount} saltate` : ''}`,
      loaded_count: loadedCount,
      skipped_count: skippedCount,
    });
  } catch (error) {
    await dbClient.query('ROLLBACK');
    console.error('[POST /supplier-orders/:id/load-inventory]', error.message);
    res.status(500).json({ success: false, error: error.message });
  } finally {
    dbClient.release();
  }
});

// ============================================================
// DELETE /api/supplier-orders/:id - Soft delete
// ============================================================
router.delete('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const result = await pool.query(`
      UPDATE supplier_orders SET deleted_at = NOW()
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