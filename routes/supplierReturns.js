// routes/supplierReturns.js
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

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

// ============================================================
// GET /api/supplier-returns - Lista resi
// ============================================================
router.get('/', authenticate, isAdmin, async (req, res) => {
  try {
    const { supplier_id, status, from_date, to_date, search } = req.query;

    let query = `
      SELECT
        sr.id, sr.return_number, sr.return_date,
        sr.supplier_id, sr.supplier_name, sr.supplier_vat,
        sr.subtotal_net, sr.iva_amount, sr.total_gross, sr.total_refund,
        sr.status, sr.reason, sr.notes,
        sr.loaded_to_inventory, sr.loaded_at, sr.sent_at,
        sr.purchase_invoice_id, sr.ddt_id,
        sr.created_at,
        COUNT(srl.id) AS lines_count
      FROM supplier_returns sr
      LEFT JOIN supplier_return_lines srl ON srl.return_id = sr.id
      WHERE sr.deleted_at IS NULL
    `;

    const params = [];

    if (supplier_id) {
      params.push(supplier_id);
      query += ` AND sr.supplier_id = $${params.length}`;
    }
    if (status) {
      params.push(status);
      query += ` AND sr.status = $${params.length}`;
    }
    if (from_date) {
      params.push(from_date);
      query += ` AND sr.return_date >= $${params.length}`;
    }
    if (to_date) {
      params.push(to_date);
      query += ` AND sr.return_date <= $${params.length}`;
    }
    if (search) {
      params.push(`%${search}%`);
      query += ` AND (sr.return_number ILIKE $${params.length} OR sr.supplier_name ILIKE $${params.length})`;
    }

    query += ` GROUP BY sr.id ORDER BY sr.return_date DESC, sr.id DESC LIMIT 200`;

    const result = await pool.query(query, params);

    res.json({ success: true, returns: result.rows });
  } catch (error) {
    console.error('[GET /supplier-returns]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/supplier-returns/:id - Dettaglio
// ============================================================
router.get('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const ret = await pool.query(
      'SELECT * FROM supplier_returns WHERE id = $1 AND deleted_at IS NULL',
      [id]
    );

    if (ret.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Reso non trovato' });
    }

    const lines = await pool.query(
      'SELECT * FROM supplier_return_lines WHERE return_id = $1 ORDER BY id',
      [id]
    );

    res.json({
      success: true,
      return: ret.rows[0],
      lines: lines.rows,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/supplier-returns - Crea reso
// ============================================================
router.post('/', authenticate, isAdmin, async (req, res) => {
  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');

    const {
      return_number,
      return_date,
      supplier_id,
      reason,
      notes,
      internal_notes,
      purchase_invoice_id,
      ddt_id,
      lines,
    } = req.body;

    if (!supplier_id) {
      await dbClient.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Fornitore obbligatorio' });
    }

    if (!lines || lines.length === 0) {
      await dbClient.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Inserisci almeno una riga' });
    }

    const supplier = await dbClient.query(
      'SELECT name, vat_number, address FROM suppliers WHERE id = $1',
      [supplier_id]
    );

    if (supplier.rowCount === 0) {
      await dbClient.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Fornitore non trovato' });
    }

    const s = supplier.rows[0];

    // Genera numero reso
    let finalNumber = toNull(return_number);
    if (!finalNumber) {
      const year = new Date().getFullYear();
      const countResult = await dbClient.query(
        'SELECT COUNT(*) FROM supplier_returns WHERE EXTRACT(YEAR FROM return_date) = $1',
        [year]
      );
      finalNumber = `RES-${year}-${String(parseInt(countResult.rows[0].count) + 1).padStart(4, '0')}`;
    }

    // Calcola totali
    let subtotalNet = 0;
    let ivaAmount = 0;

    const preparedLines = lines.map((l) => {
      const qty = parseFloat(l.quantity) || 0;
      const unitPrice = parseFloat(l.unit_price || l.unit_net_price) || 0;
      const vatRate = parseFloat(l.vat_rate) || 22;
      const discPct = parseFloat(l.discount_percent) || 0;

      const lineNet = qty * unitPrice * (1 - discPct / 100);
      const lineVat = lineNet * (vatRate / 100);
      const lineGross = lineNet + lineVat;

      subtotalNet += lineNet;
      ivaAmount += lineVat;

      return {
        ...l,
        quantity: qty,
        unit_price: unitPrice,
        vat_rate: vatRate,
        discount_percent: discPct,
        total_price: Math.round(lineGross * 100) / 100,
        total_net_line: Math.round(lineNet * 100) / 100,
        total_gross_line: Math.round(lineGross * 100) / 100,
      };
    });

    const totalGross = subtotalNet + ivaAmount;

    // Inserisci testata
    const returnResult = await dbClient.query(`
      INSERT INTO supplier_returns (
        return_number, return_date,
        supplier_id, supplier_name, supplier_vat, supplier_address,
        status, reason, notes, internal_notes,
        purchase_invoice_id, ddt_id,
        subtotal_net, iva_amount, total_gross, total_refund,
        created_by
      ) VALUES (
        $1, $2,
        $3, $4, $5, $6,
        'bozza', $7, $8, $9,
        $10, $11,
        $12, $13, $14, $14,
        $15
      )
      RETURNING id, return_number
    `, [
      finalNumber,
      return_date || new Date().toISOString().split('T')[0],
      supplier_id, s.name, s.vat_number, s.address,
      toNull(reason), toNull(notes), toNull(internal_notes),
      toInt(purchase_invoice_id), toInt(ddt_id),
      Math.round(subtotalNet * 100) / 100,
      Math.round(ivaAmount * 100) / 100,
      Math.round(totalGross * 100) / 100,
      req.user.id,
    ]);

    const returnId = returnResult.rows[0].id;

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
        INSERT INTO supplier_return_lines (
          return_id, product_id, product_code, product_name,
          quantity, unit_price, vat_rate, discount_percent,
          total_price, total_net_line, total_gross_line,
          reason, notes
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      `, [
        returnId,
        productId,
        toNull(line.product_code),
        toNull(line.product_name),
        line.quantity,
        line.unit_price,
        line.vat_rate,
        line.discount_percent,
        line.total_price,
        line.total_net_line,
        line.total_gross_line,
        toNull(line.reason),
        toNull(line.notes),
      ]);
    }

    await dbClient.query('COMMIT');

    res.json({
      success: true,
      message: 'Reso creato',
      return: {
        id: returnId,
        return_number: returnResult.rows[0].return_number,
      },
    });
  } catch (error) {
    await dbClient.query('ROLLBACK');
    console.error('[POST /supplier-returns] ERRORE:', error.message);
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
// PUT /api/supplier-returns/:id - Modifica
// ============================================================
router.put('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { return_date, reason, notes, internal_notes, status } = req.body;

    const result = await pool.query(`
      UPDATE supplier_returns SET
        return_date = COALESCE($1, return_date),
        reason = COALESCE($2, reason),
        notes = COALESCE($3, notes),
        internal_notes = COALESCE($4, internal_notes),
        status = COALESCE($5, status),
        updated_at = NOW()
      WHERE id = $6 AND deleted_at IS NULL
      RETURNING id
    `, [
      toNull(return_date), toNull(reason), toNull(notes),
      toNull(internal_notes), toNull(status), id,
    ]);

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Reso non trovato' });
    }

    res.json({ success: true, message: 'Reso aggiornato' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/supplier-returns/:id/send - Segna come inviato
// ============================================================
router.post('/:id/send', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const result = await pool.query(`
      UPDATE supplier_returns SET
        status = 'inviato',
        sent_at = NOW(),
        updated_at = NOW()
      WHERE id = $1 AND status = 'bozza' AND deleted_at IS NULL
      RETURNING id
    `, [id]);

    if (result.rowCount === 0) {
      return res.status(400).json({ success: false, message: 'Reso non trovato o già inviato' });
    }

    res.json({ success: true, message: 'Reso inviato al fornitore' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/supplier-returns/:id/load-inventory - Scarica magazzino
// ============================================================
router.post('/:id/load-inventory', authenticate, isAdmin, async (req, res) => {
  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');

    const { id } = req.params;

    const ret = await dbClient.query(
      'SELECT * FROM supplier_returns WHERE id = $1 AND deleted_at IS NULL',
      [id]
    );

    if (ret.rowCount === 0) {
      await dbClient.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Reso non trovato' });
    }

    if (ret.rows[0].loaded_to_inventory) {
      await dbClient.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Magazzino già scaricato' });
    }

    const lines = await dbClient.query(
      'SELECT * FROM supplier_return_lines WHERE return_id = $1',
      [id]
    );

    let loadedCount = 0;
    let skippedCount = 0;

    for (const line of lines.rows) {
      if (!line.product_id) {
        skippedCount++;
        continue;
      }

      // Scarica (sottrai quantità)
      await dbClient.query(`
        UPDATE inventory SET
          quantity = quantity - $1,
          last_updated = NOW()
        WHERE product_id = $2
      `, [line.quantity, line.product_id]);

      // Movimento
      await dbClient.query(`
        INSERT INTO inventory_movements (
          product_id, type, quantity, motivo, riferimento, operator_id
        ) VALUES ($1, 'scarico', $2, 'reso a fornitore', $3, $4)
      `, [
        line.product_id,
        -line.quantity,
        ret.rows[0].return_number,
        req.user.id,
      ]);

      await dbClient.query(`
        UPDATE supplier_return_lines SET loaded_to_inventory = TRUE
        WHERE id = $1
      `, [line.id]);

      loadedCount++;
    }

    await dbClient.query(`
      UPDATE supplier_returns SET
        loaded_to_inventory = TRUE,
        loaded_at = NOW(),
        status = CASE WHEN status = 'bozza' THEN 'inviato' ELSE status END,
        updated_at = NOW()
      WHERE id = $1
    `, [id]);

    await dbClient.query('COMMIT');

    res.json({
      success: true,
      message: `Magazzino scaricato: ${loadedCount} righe${skippedCount > 0 ? `, ${skippedCount} saltate` : ''}`,
      loaded_count: loadedCount,
      skipped_count: skippedCount,
    });
  } catch (error) {
    await dbClient.query('ROLLBACK');
    console.error('[POST /supplier-returns/:id/load-inventory]', error.message);
    res.status(500).json({ success: false, error: error.message });
  } finally {
    dbClient.release();
  }
});

// ============================================================
// DELETE /api/supplier-returns/:id - Soft delete
// ============================================================
router.delete('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const result = await pool.query(`
      UPDATE supplier_returns SET deleted_at = NOW()
      WHERE id = $1 AND deleted_at IS NULL
      RETURNING id
    `, [id]);

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Reso non trovato' });
    }

    res.json({ success: true, message: 'Reso spostato nel cestino' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;