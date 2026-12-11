// routes/inventory.js
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

// ============================================================
// GET /api/inventory - Lista inventario (con paginazione)
// ============================================================
router.get('/', authenticate, async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 50;
    const offset = parseInt(req.query.offset) || 0;

    const result = await pool.query(`
      SELECT
        i.product_id, i.quantity, i.min_stock, i.max_stock,
        p.code, p.name, p.image_url, p.base_price,
        c.name AS category_name,
        -- Controlla se c'è almeno un movimento di carico (usando la colonna 'type')
        EXISTS (
          SELECT 1 FROM inventory_movements im 
          WHERE im.product_id = i.product_id AND im.type = 'carico'
        ) AS is_loaded
      FROM inventory i
      LEFT JOIN products p ON p.id = i.product_id
      LEFT JOIN categories c ON c.id = p.category_id
      WHERE p.deleted_at IS NULL
      ORDER BY p.name
      LIMIT $1 OFFSET $2
    `, [limit, offset]);

    const countResult = await pool.query(`
      SELECT COUNT(*) FROM inventory i
      LEFT JOIN products p ON p.id = i.product_id
      WHERE p.deleted_at IS NULL
    `);

    const total = parseInt(countResult.rows[0].count);

    res.json({ 
      success: true, 
      inventory: result.rows,
      total: total,
      hasMore: (offset + limit) < total
    });
  } catch (error) {
    console.error('[GET /inventory] ERRORE:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/inventory/stats - Statistiche magazzino
// ============================================================
router.get('/stats', authenticate, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT 
        COUNT(*) AS total_products,
        COALESCE(SUM(i.quantity), 0) AS total_quantity,
        COUNT(CASE WHEN i.quantity = 0 THEN 1 END) AS out_of_stock,
        COUNT(CASE WHEN i.quantity > 0 AND i.quantity <= i.min_stock THEN 1 END) AS low_stock
      FROM inventory i
      LEFT JOIN products p ON p.id = i.product_id
      WHERE p.deleted_at IS NULL
    `);
    res.json({ success: true, stats: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/inventory/low-stock - Prodotti in esaurimento
// ============================================================
router.get('/low-stock', authenticate, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        i.product_id, i.quantity, i.min_stock,
        p.code, p.name
      FROM inventory i
      LEFT JOIN products p ON p.id = i.product_id
      WHERE p.deleted_at IS NULL
        AND i.quantity > 0
        AND i.quantity <= i.min_stock
      ORDER BY i.quantity ASC
      LIMIT 100
    `);
    res.json({ success: true, inventory: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/inventory/:productId - Dettaglio inventario singolo prodotto
// ============================================================
router.get('/:productId', authenticate, async (req, res) => {
  try {
    const { productId } = req.params;
    const result = await pool.query(`
      SELECT
        i.product_id, i.quantity, i.min_stock, i.max_stock,
        p.code, p.name, p.image_url, p.base_price
      FROM inventory i
      LEFT JOIN products p ON p.id = i.product_id
      WHERE i.product_id = $1 AND p.deleted_at IS NULL
    `, [productId]);

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Inventario non trovato' });
    }
    res.json({ success: true, inventory: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/inventory/movement - Registra movimento di magazzino
// ============================================================
router.post('/movement', authenticate, isAdmin, async (req, res) => {
  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');
    const { product_id, quantity, movement_type, notes } = req.body;

    if (!product_id || !quantity || !movement_type) {
      await dbClient.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Dati mancanti' });
    }

    let invRes = await dbClient.query(
      'SELECT product_id, quantity FROM inventory WHERE product_id = $1',
      [product_id]
    );

    let currentQty = 0;

    if (invRes.rowCount === 0) {
      await dbClient.query(
        'INSERT INTO inventory (product_id, quantity, min_stock, max_stock) VALUES ($1, 0, 5, 100)',
        [product_id]
      );
    } else {
      currentQty = invRes.rows[0].quantity;
    }

    let newQty = currentQty;
    if (movement_type === 'carico') {
      newQty += parseFloat(quantity);
    } else if (movement_type === 'scarico') {
      newQty -= parseFloat(quantity);
      if (newQty < 0) {
        await dbClient.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'Quantità insufficiente in magazzino' });
      }
    } else if (movement_type === 'rettifica') {
      newQty = parseFloat(quantity);
    }

    await dbClient.query(
      'UPDATE inventory SET quantity = $1, last_updated = NOW() WHERE product_id = $2',
      [newQty, product_id]
    );

    try {
      // Usa le colonne corrette: 'type' e 'note'
      await dbClient.query(`
        INSERT INTO inventory_movements (product_id, type, quantity, note, user_id)
        VALUES ($1, $2, $3, $4, $5)
      `, [product_id, movement_type, quantity, notes || null, req.user.id]);
    } catch (movErr) {
      console.warn('Errore inserimento movimento:', movErr.message);
      // Non blocchiamo il movimento se la tabella ha problemi, ma logghiamo
    }

    await dbClient.query('COMMIT');
    res.json({ success: true, message: 'Movimento registrato', new_quantity: newQty });
  } catch (error) {
    await dbClient.query('ROLLBACK');
    console.error('[POST /inventory/movement] ERRORE:', error.message);
    res.status(500).json({ success: false, error: error.message });
  } finally {
    dbClient.release();
  }
});

module.exports = router;