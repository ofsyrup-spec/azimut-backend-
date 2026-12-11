// routes/creditNotes.js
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
// GET /api/credit-notes - Lista
// ============================================================
router.get('/', authenticate, isAdmin, async (req, res) => {
  try {
    const { supplier_id, status, from_date, to_date, search } = req.query;

    let query = `
      SELECT
        cn.id, cn.credit_note_number, cn.internal_number,
        cn.credit_note_date, cn.registration_date,
        cn.supplier_id, cn.supplier_name, cn.supplier_vat,
        cn.subtotal_net, cn.iva_amount, cn.total_gross,
        cn.reason, cn.status, cn.notes,
        cn.purchase_invoice_id, cn.supplier_return_id,
        cn.created_at,
        COUNT(cnl.id) AS lines_count
      FROM credit_notes cn
      LEFT JOIN credit_note_lines cnl ON cnl.credit_note_id = cn.id
      WHERE cn.deleted_at IS NULL
    `;

    const params = [];

    if (supplier_id) {
      params.push(supplier_id);
      query += ` AND cn.supplier_id = $${params.length}`;
    }
    if (status) {
      params.push(status);
      query += ` AND cn.status = $${params.length}`;
    }
    if (from_date) {
      params.push(from_date);
      query += ` AND cn.credit_note_date >= $${params.length}`;
    }
    if (to_date) {
      params.push(to_date);
      query += ` AND cn.credit_note_date <= $${params.length}`;
    }
    if (search) {
      params.push(`%${search}%`);
      query += ` AND (cn.credit_note_number ILIKE $${params.length} OR cn.supplier_name ILIKE $${params.length})`;
    }

    query += ` GROUP BY cn.id ORDER BY cn.credit_note_date DESC, cn.id DESC LIMIT 200`;

    const result = await pool.query(query, params);

    res.json({ success: true, notes: result.rows });
  } catch (error) {
    console.error('[GET /credit-notes]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/credit-notes/:id - Dettaglio
// ============================================================
router.get('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const note = await pool.query(
      'SELECT * FROM credit_notes WHERE id = $1 AND deleted_at IS NULL',
      [id]
    );

    if (note.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Nota di credito non trovata' });
    }

    const lines = await pool.query(
      'SELECT * FROM credit_note_lines WHERE credit_note_id = $1 ORDER BY id',
      [id]
    );

    res.json({
      success: true,
      note: note.rows[0],
      lines: lines.rows,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/credit-notes - Crea nota di credito
// ============================================================
router.post('/', authenticate, isAdmin, async (req, res) => {
  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');

    const {
      credit_note_number,
      internal_number,
      credit_note_date,
      registration_date,
      supplier_id,
      reason,
      notes,
      internal_notes,
      purchase_invoice_id,
      supplier_return_id,
      lines,
    } = req.body;

    console.log('[POST /credit-notes] Body:', {
      credit_note_number,
      supplier_id,
      lines_count: lines?.length || 0,
    });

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

    // Genera numero
    let finalNumber = toNull(credit_note_number);
    if (!finalNumber) {
      const year = new Date().getFullYear();
      const countResult = await dbClient.query(
        'SELECT COUNT(*) FROM credit_notes WHERE EXTRACT(YEAR FROM credit_note_date) = $1',
        [year]
      );
      finalNumber = `NC-${year}-${String(parseInt(countResult.rows[0].count) + 1).padStart(4, '0')}`;
    }

    // Calcola totali
    let subtotalNet = 0;
    let ivaAmount = 0;

    const preparedLines = lines.map((l) => {
      const qty = parseFloat(l.quantity) || 0;
      const unitPrice = parseFloat(l.unit_net_price) || 0;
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
        unit_net_price: unitPrice,
        vat_rate: vatRate,
        discount_percent: discPct,
        total_net_line: Math.round(lineNet * 100) / 100,
        total_gross_line: Math.round(lineGross * 100) / 100,
      };
    });

    const totalGross = subtotalNet + ivaAmount;

    const noteResult = await dbClient.query(`
      INSERT INTO credit_notes (
        credit_note_number, internal_number,
        credit_note_date, registration_date,
        supplier_id, supplier_name, supplier_vat, supplier_address,
        purchase_invoice_id, supplier_return_id,
        subtotal_net, iva_amount, total_gross,
        reason, status, notes, internal_notes, created_by
      ) VALUES (
        $1, $2,
        $3, $4,
        $5, $6, $7, $8,
        $9, $10,
        $11, $12, $13,
        $14, 'registrata', $15, $16, $17
      )
      RETURNING id, credit_note_number
    `, [
      finalNumber,
      toNull(internal_number),
      credit_note_date || new Date().toISOString().split('T')[0],
      registration_date || new Date().toISOString().split('T')[0],
      supplier_id, s.name, s.vat_number, s.address,
      toInt(purchase_invoice_id), toInt(supplier_return_id),
      Math.round(subtotalNet * 100) / 100,
      Math.round(ivaAmount * 100) / 100,
      Math.round(totalGross * 100) / 100,
      toNull(reason),
      toNull(notes),
      toNull(internal_notes),
      req.user.id,
    ]);

    const noteId = noteResult.rows[0].id;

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
        INSERT INTO credit_note_lines (
          credit_note_id, product_id, product_code, product_name, product_description,
          quantity, unit_net_price, discount_percent, vat_rate,
          total_net_line, total_gross_line, note
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      `, [
        noteId,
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
      message: 'Nota di credito creata',
      note: {
        id: noteId,
        credit_note_number: noteResult.rows[0].credit_note_number,
      },
    });
  } catch (error) {
    await dbClient.query('ROLLBACK');
    console.error('[POST /credit-notes] ERRORE:', error.message);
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
// PUT /api/credit-notes/:id - Modifica
// ============================================================
router.put('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { internal_number, reason, notes, internal_notes, status } = req.body;

    const result = await pool.query(`
      UPDATE credit_notes SET
        internal_number = COALESCE($1, internal_number),
        reason = COALESCE($2, reason),
        notes = COALESCE($3, notes),
        internal_notes = COALESCE($4, internal_notes),
        status = COALESCE($5, status),
        updated_at = NOW()
      WHERE id = $6 AND deleted_at IS NULL
      RETURNING id
    `, [
      toNull(internal_number), toNull(reason), toNull(notes),
      toNull(internal_notes), toNull(status), id,
    ]);

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Nota di credito non trovata' });
    }

    res.json({ success: true, message: 'Nota di credito aggiornata' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// DELETE /api/credit-notes/:id - Soft delete
// ============================================================
router.delete('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const result = await pool.query(`
      UPDATE credit_notes SET deleted_at = NOW()
      WHERE id = $1 AND deleted_at IS NULL
      RETURNING id
    `, [id]);

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Nota di credito non trovata' });
    }

    res.json({ success: true, message: 'Nota di credito spostata nel cestino' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;