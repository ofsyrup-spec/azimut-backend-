// routes/counterSales.js
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

// GET /api/counter-sales - esclude cestinati
router.get('/', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        cs.id, cs.sale_number, cs.sale_date,
        cs.client_name, cs.payment_method,
        cs.total_gross, cs.invoice_id,
        COUNT(csl.id) AS lines_count
      FROM counter_sales cs
      LEFT JOIN counter_sale_lines csl ON csl.sale_id = cs.id
      WHERE cs.deleted_at IS NULL
      GROUP BY cs.id
      ORDER BY cs.sale_date DESC
      LIMIT 100
    `);
    res.json({ success: true, sales: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/counter-sales/:id
router.get('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const sale = await pool.query(
      'SELECT * FROM counter_sales WHERE id = $1 AND deleted_at IS NULL',
      [id]
    );
    if (sale.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Vendita non trovata' });
    }
    const lines = await pool.query('SELECT * FROM counter_sale_lines WHERE sale_id = $1 ORDER BY id', [id]);
    res.json({ success: true, sale: sale.rows[0], lines: lines.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/counter-sales
router.post('/', authenticate, isAdmin, async (req, res) => {
  try {
    const {
      client_id, client_name, client_vat,
      payment_method, invoice_requested, notes, lines
    } = req.body;

    if (!lines || lines.length === 0) {
      return res.status(400).json({ success: false, message: 'Il carrello è vuoto' });
    }

    const year = new Date().getFullYear();
    const countResult = await pool.query(
      'SELECT COUNT(*) FROM counter_sales WHERE EXTRACT(YEAR FROM sale_date) = $1',
      [year]
    );
    const saleNumber = `VB-${year}-${String(parseInt(countResult.rows[0].count) + 1).padStart(4, '0')}`;

    let subtotalNet = 0, totalIva = 0;
    for (const line of lines) {
      const lineNet = line.quantity * line.unit_net_price;
      subtotalNet += lineNet;
      totalIva += lineNet * ((line.vat_rate || 22) / 100);
    }
    const totalGross = subtotalNet + totalIva;

    const result = await pool.query(`
      INSERT INTO counter_sales (
        sale_number, client_id, client_name, client_vat,
        payment_method, payment_status,
        subtotal_net, iva_amount, total_gross,
        invoice_requested, notes, created_by
      ) VALUES ($1, $2, $3, $4, $5, 'pagata', $6, $7, $8, $9, $10, $11)
      RETURNING id, sale_number
    `, [
      saleNumber, client_id || null, client_name, client_vat,
      payment_method || 'contanti',
      subtotalNet, totalIva, totalGross,
      invoice_requested || false, notes, req.user.id
    ]);

    const saleId = result.rows[0].id;

    for (const line of lines) {
      const lineNet = line.quantity * line.unit_net_price;
      const lineGross = lineNet * (1 + (line.vat_rate || 22) / 100);

      await pool.query(`
        INSERT INTO counter_sale_lines (
          sale_id, product_id, product_code, product_name,
          quantity, unit_net_price, vat_rate,
          total_net_line, total_gross_line
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      `, [
        saleId, line.product_id, line.product_code, line.product_name,
        line.quantity, line.unit_net_price, line.vat_rate || 22,
        lineNet, lineGross
      ]);

      // Scarica dal magazzino
      await pool.query(`
        UPDATE inventory SET quantity = quantity - $1, last_updated = NOW()
        WHERE product_id = $2
      `, [line.quantity, line.product_id]);

      // Registra movimento
      await pool.query(`
        INSERT INTO inventory_movements (
          product_id, type, quantity, motivo, riferimento, operator_id
        ) VALUES ($1, 'scarico', $2, 'vendita al banco', $3, $4)
      `, [line.product_id, -line.quantity, saleNumber, req.user.id]);
    }

    res.json({ success: true, message: 'Vendita registrata', sale: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// DELETE /api/counter-sales/:id - Soft delete (va nel cestino)
router.delete('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const result = await pool.query(`
      UPDATE counter_sales SET deleted_at = NOW()
      WHERE id = $1 AND deleted_at IS NULL
      RETURNING id
    `, [id]);

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Vendita non trovata' });
    }

    res.json({ success: true, message: 'Vendita spostata nel cestino' });

  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;
