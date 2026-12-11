// routes/inventories.js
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
// GET /api/inventories - Lista inventari
// ============================================================
router.get('/', authenticate, isAdmin, async (req, res) => {
  try {
    const { status, search } = req.query;

    let query = `
      SELECT
        s.id, s.session_number, s.name, s.description,
        s.status, s.started_at, s.closed_at, s.reopened_at, s.reopen_count,
        s.total_products, s.counted_products, s.differences_count,
        s.total_difference_value, s.created_at,
        u.name AS created_by_name
      FROM inventory_sessions s
      LEFT JOIN users u ON u.id = s.created_by
      WHERE s.deleted_at IS NULL
    `;

    const params = [];

    if (status) {
      params.push(status);
      query += ` AND s.status = $${params.length}`;
    }

    if (search) {
      params.push(`%${search}%`);
      query += ` AND (s.name ILIKE $${params.length} OR s.session_number ILIKE $${params.length})`;
    }

    query += ` ORDER BY s.created_at DESC LIMIT 100`;

    const result = await pool.query(query, params);

    res.json({ success: true, sessions: result.rows });
  } catch (error) {
    console.error('[GET /inventories]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/inventories/:id - Dettaglio con righe
// ============================================================
router.get('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const session = await pool.query(
      'SELECT * FROM inventory_sessions WHERE id = $1 AND deleted_at IS NULL',
      [id]
    );

    if (session.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Inventario non trovato' });
    }

    const lines = await pool.query(
      'SELECT * FROM inventory_session_lines WHERE session_id = $1 ORDER BY id',
      [id]
    );

    res.json({
      success: true,
      session: session.rows[0],
      lines: lines.rows,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/inventories - Crea nuovo inventario (bozza)
// ============================================================
router.post('/', authenticate, isAdmin, async (req, res) => {
  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');

    const { name, description, category_filter, notes } = req.body;

    if (!name || name.trim() === '') {
      await dbClient.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Nome obbligatorio' });
    }

    // Genera numero sessione
    const year = new Date().getFullYear();
    const countResult = await dbClient.query(
      'SELECT COUNT(*) FROM inventory_sessions WHERE EXTRACT(YEAR FROM created_at) = $1',
      [year]
    );
    const sessionNumber = `INV-${year}-${String(parseInt(countResult.rows[0].count) + 1).padStart(4, '0')}`;

    // Normalizza category_filter
    let catFilter = null;
    if (category_filter && Array.isArray(category_filter) && category_filter.length > 0) {
      catFilter = category_filter.map((c) => parseInt(c, 10)).filter((c) => !isNaN(c));
      if (catFilter.length === 0) catFilter = null;
    }

    // Crea sessione
    const sessionResult = await dbClient.query(`
      INSERT INTO inventory_sessions (
        session_number, name, description, category_filter,
        status, notes, created_by
      ) VALUES ($1, $2, $3, $4, 'bozza', $5, $6)
      RETURNING id, session_number, name
    `, [
      sessionNumber,
      name.trim(),
      toNull(description),
      catFilter,
      toNull(notes),
      req.user.id,
    ]);

    const sessionId = sessionResult.rows[0].id;

    // Popola righe con i prodotti attivi (incluso Barcode)
    // Se vuoi escludere i prodotti a zero, scommenta la riga "AND COALESCE(i.quantity, 0) > 0"
    let productQuery = `
      SELECT
        p.id, p.code, p.barcode, p.name, p.category_id,
        c.name AS category_name,
        p.supplier_price, p.base_price,
        COALESCE(i.quantity, 0) AS stock
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN inventory i ON i.product_id = p.id
      WHERE p.is_active = TRUE AND p.deleted_at IS NULL
      AND COALESCE(i.quantity, 0) > 0
    `;

    const params = [];

    if (catFilter && catFilter.length > 0) {
      params.push(catFilter);
      productQuery += ` AND (p.category_id = ANY($${params.length}) OR p.category_id IN (
        SELECT id FROM categories WHERE parent_id = ANY($${params.length})
      ))`;
    }

    productQuery += ' ORDER BY p.name';

    const products = await dbClient.query(productQuery, params);

    for (const p of products.rows) {
      const unitCost = parseFloat(p.supplier_price || p.base_price || 0);
      const expectedStock = parseInt(p.stock, 10) || 0;

      await dbClient.query(`
        INSERT INTO inventory_session_lines (
          session_id, product_id, product_code, barcode, product_name,
          category_name, expected_quantity, unit_cost
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      `, [
        sessionId,
        p.id,
        p.code,
        p.barcode || null,
        p.name,
        p.category_name,
        expectedStock,
        unitCost,
      ]);
    }

    // Aggiorna total_products
    await dbClient.query(`
      UPDATE inventory_sessions SET total_products = $1 WHERE id = $2
    `, [products.rowCount, sessionId]);

    await dbClient.query('COMMIT');

    res.json({
      success: true,
      message: `Inventario creato con ${products.rowCount} prodotti`,
      session: {
        id: sessionId,
        session_number: sessionNumber,
        name: name.trim(),
        total_products: products.rowCount,
      },
    });
  } catch (error) {
    await dbClient.query('ROLLBACK');
    console.error('[POST /inventories]', error.message);
    res.status(500).json({ success: false, error: error.message, detail: error.detail });
  } finally {
    dbClient.release();
  }
});

// ============================================================
// PUT /api/inventories/:id - Modifica metadati
// ============================================================
router.put('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, description, notes } = req.body;

    const result = await pool.query(`
      UPDATE inventory_sessions SET
        name = COALESCE($1, name),
        description = COALESCE($2, description),
        notes = COALESCE($3, notes),
        updated_at = NOW()
      WHERE id = $4 AND deleted_at IS NULL
      RETURNING id
    `, [toNull(name), toNull(description), toNull(notes), id]);

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Inventario non trovato' });
    }

    res.json({ success: true, message: 'Inventario aggiornato' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// PUT /api/inventories/:id/lines/:lineId - Aggiorna quantità contata
// ============================================================
router.put('/:id/lines/:lineId', authenticate, isAdmin, async (req, res) => {
  try {
    const { id, lineId } = req.params;
    const { counted_quantity, notes } = req.body;

    const session = await pool.query(
      'SELECT status FROM inventory_sessions WHERE id = $1 AND deleted_at IS NULL',
      [id]
    );

    if (session.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Inventario non trovato' });
    }

    if (session.rows[0].status === 'chiuso') {
      return res.status(400).json({ success: false, message: 'Inventario chiuso, non modificabile' });
    }

    const line = await pool.query(
      'SELECT * FROM inventory_session_lines WHERE id = $1 AND session_id = $2',
      [lineId, id]
    );

    if (line.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Riga non trovata' });
    }

    const counted = toInt(counted_quantity);
    const expected = parseInt(line.rows[0].expected_quantity || 0, 10);
    const unitCost = parseFloat(line.rows[0].unit_cost || 0);

    const difference = counted !== null ? counted - expected : null;
    const differenceValue = difference !== null ? difference * unitCost : null;

    await pool.query(`
      UPDATE inventory_session_lines SET
        counted_quantity = $1,
        difference = $2,
        difference_value = $3,
        counted = $4,
        counted_at = CASE WHEN $4 THEN NOW() ELSE NULL END,
        counted_by = $5,
        notes = COALESCE($6, notes)
      WHERE id = $7
    `, [
      counted,
      difference,
      differenceValue,
      counted !== null,
      counted !== null ? req.user.id : null,
      toNull(notes),
      lineId,
    ]);

    await pool.query(`
      UPDATE inventory_sessions SET
        counted_products = (
          SELECT COUNT(*) FROM inventory_session_lines
          WHERE session_id = $1 AND counted = TRUE
        ),
        differences_count = (
          SELECT COUNT(*) FROM inventory_session_lines
          WHERE session_id = $1 AND counted = TRUE AND difference != 0
        ),
        total_difference_value = (
          SELECT COALESCE(SUM(difference_value), 0) FROM inventory_session_lines
          WHERE session_id = $1 AND counted = TRUE
        ),
        updated_at = NOW()
      WHERE id = $1
    `, [id]);

    res.json({
      success: true,
      message: 'Riga aggiornata',
      difference,
      difference_value: differenceValue,
    });
  } catch (error) {
    console.error('[PUT /inventories/:id/lines/:lineId]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/inventories/:id/open - Apri inventario
// ============================================================
router.post('/:id/open', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const result = await pool.query(`
      UPDATE inventory_sessions SET
        status = 'aperto',
        started_at = COALESCE(started_at, NOW()),
        updated_at = NOW()
      WHERE id = $1 AND status = 'bozza' AND deleted_at IS NULL
      RETURNING id
    `, [id]);

    if (result.rowCount === 0) {
      return res.status(400).json({ success: false, message: 'Inventario non in bozza' });
    }

    res.json({ success: true, message: 'Inventario aperto' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/inventories/:id/close - Chiudi e applica differenze
// ============================================================
router.post('/:id/close', authenticate, isAdmin, async (req, res) => {
  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');

    const { id } = req.params;

    const session = await dbClient.query(
      'SELECT * FROM inventory_sessions WHERE id = $1 AND deleted_at IS NULL',
      [id]
    );

    if (session.rowCount === 0) {
      await dbClient.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Inventario non trovato' });
    }

    if (session.rows[0].status === 'chiuso') {
      await dbClient.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Inventario già chiuso' });
    }

    const lines = await dbClient.query(`
      SELECT * FROM inventory_session_lines
      WHERE session_id = $1 AND counted = TRUE
    `, [id]);

    let updated = 0;

    for (const line of lines.rows) {
      const counted = parseInt(line.counted_quantity || 0, 10);
      const expected = parseInt(line.expected_quantity || 0, 10);
      const difference = counted - expected;

      await dbClient.query(`
        UPDATE inventory SET
          quantity = $1,
          last_updated = NOW()
        WHERE product_id = $2
      `, [counted, line.product_id]);

      const checkInv = await dbClient.query(
        'SELECT id FROM inventory WHERE product_id = $1',
        [line.product_id]
      );
      if (checkInv.rowCount === 0) {
        await dbClient.query(`
          INSERT INTO inventory (product_id, quantity, min_stock, max_stock, last_updated)
          VALUES ($1, $2, 0, 100, NOW())
        `, [line.product_id, counted]);
      }

      await dbClient.query(`
        INSERT INTO inventory_movements (
          product_id, type, quantity, motivo, riferimento, operator_id
        ) VALUES ($1, 'rettifica', $2, 'inventario fisico', $3, $4)
      `, [
        line.product_id,
        difference,
        session.rows[0].session_number,
        req.user.id,
      ]);

      updated++;
    }

    await dbClient.query(`
      UPDATE inventory_sessions SET
        status = 'chiuso',
        closed_at = NOW(),
        closed_by = $1,
        counted_products = (
          SELECT COUNT(*) FROM inventory_session_lines WHERE session_id = $2 AND counted = TRUE
        ),
        differences_count = (
          SELECT COUNT(*) FROM inventory_session_lines WHERE session_id = $2 AND counted = TRUE AND difference != 0
        ),
        total_difference_value = (
          SELECT COALESCE(SUM(difference_value), 0) FROM inventory_session_lines WHERE session_id = $2 AND counted = TRUE
        ),
        updated_at = NOW()
      WHERE id = $2
    `, [req.user.id, id]);

    await dbClient.query('COMMIT');

    res.json({
      success: true,
      message: `Inventario chiuso. ${updated} prodotti aggiornati.`,
      updated_count: updated,
    });
  } catch (error) {
    await dbClient.query('ROLLBACK');
    console.error('[POST /inventories/:id/close]', error.message);
    res.status(500).json({ success: false, error: error.message });
  } finally {
    dbClient.release();
  }
});

// ============================================================
// POST /api/inventories/:id/reopen - Riapri (con permessi)
// ============================================================
router.post('/:id/reopen', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const result = await pool.query(`
      UPDATE inventory_sessions SET
        status = 'aperto',
        reopened_at = NOW(),
        reopen_count = reopen_count + 1,
        closed_at = NULL,
        updated_at = NOW()
      WHERE id = $1 AND status = 'chiuso' AND deleted_at IS NULL
      RETURNING id, reopen_count
    `, [id]);

    if (result.rowCount === 0) {
      return res.status(400).json({ success: false, message: 'Inventario non chiuso' });
    }

    res.json({
      success: true,
      message: `Inventario riaperto (volta ${result.rows[0].reopen_count})`,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/inventories/:id/cancel - Annulla
// ============================================================
router.post('/:id/cancel', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const result = await pool.query(`
      UPDATE inventory_sessions SET
        status = 'annullato',
        updated_at = NOW()
      WHERE id = $1 AND status IN ('bozza', 'aperto') AND deleted_at IS NULL
      RETURNING id
    `, [id]);

    if (result.rowCount === 0) {
      return res.status(400).json({ success: false, message: 'Inventario non annullabile' });
    }

    res.json({ success: true, message: 'Inventario annullato' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// DELETE /api/inventories/:id - Soft delete
// ============================================================
router.delete('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const result = await pool.query(`
      UPDATE inventory_sessions SET deleted_at = NOW()
      WHERE id = $1 AND deleted_at IS NULL
      RETURNING id
    `, [id]);

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Inventario non trovato' });
    }

    res.json({ success: true, message: 'Inventario spostato nel cestino' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;