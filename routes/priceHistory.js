// routes/priceHistory.js
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

// GET /api/price-history/:clientId/:productId
router.get('/:clientId/:productId', authenticate, isAdmin, async (req, res) => {
  try {
    const { clientId, productId } = req.params;
    const result = await pool.query(`
      SELECT price, created_at
      FROM price_history
      WHERE client_id = $1 AND product_id = $2
      ORDER BY created_at DESC
      LIMIT 5
    `, [clientId, productId]);
    res.json({ success: true, history: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;
