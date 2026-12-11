// routes/stats.js
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

// GET /api/stats/overview - KPI generali
router.get('/overview', authenticate, isAdmin, async (req, res) => {
  try {
    const kpi = (await pool.query(`
      SELECT
        -- Fatturato mese corrente (ordini + vendite banco + fatture)
        COALESCE((
          SELECT SUM(total_gross) FROM invoices
          WHERE deleted_at IS NULL
            AND EXTRACT(YEAR FROM invoice_date) = EXTRACT(YEAR FROM CURRENT_DATE)
            AND EXTRACT(MONTH FROM invoice_date) = EXTRACT(MONTH FROM CURRENT_DATE)
        ), 0) AS invoice_month,

        COALESCE((
          SELECT SUM(total_gross) FROM orders
          WHERE deleted_at IS NULL
            AND EXTRACT(YEAR FROM order_date) = EXTRACT(YEAR FROM CURRENT_DATE)
            AND EXTRACT(MONTH FROM order_date) = EXTRACT(MONTH FROM CURRENT_DATE)
        ), 0) AS orders_month,

        COALESCE((
          SELECT SUM(total_gross) FROM counter_sales
          WHERE deleted_at IS NULL
            AND EXTRACT(YEAR FROM sale_date) = EXTRACT(YEAR FROM CURRENT_DATE)
            AND EXTRACT(MONTH FROM sale_date) = EXTRACT(MONTH FROM CURRENT_DATE)
        ), 0) AS counter_month,

        -- Conteggi mese
        (SELECT COUNT(*) FROM orders
          WHERE deleted_at IS NULL
            AND EXTRACT(YEAR FROM order_date) = EXTRACT(YEAR FROM CURRENT_DATE)
            AND EXTRACT(MONTH FROM order_date) = EXTRACT(MONTH FROM CURRENT_DATE)
        ) AS orders_month_count,

        (SELECT COUNT(*) FROM clients
          WHERE is_active = TRUE
            AND EXTRACT(YEAR FROM created_at) = EXTRACT(YEAR FROM CURRENT_DATE)
            AND EXTRACT(MONTH FROM created_at) = EXTRACT(MONTH FROM CURRENT_DATE)
        ) AS new_clients_month,

        (SELECT COUNT(*) FROM products
          WHERE is_active = TRUE AND deleted_at IS NULL
        ) AS active_products,

        -- Fatture scadute
        (SELECT COUNT(*) FROM invoices
          WHERE deleted_at IS NULL
            AND payment_status IN ('da_pagare', 'scaduta')
        ) AS unpaid_invoices
    `)).rows[0];

    res.json({ success: true, kpi });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/stats/revenue - Fatturato ultimi 12 mesi
router.get('/revenue', authenticate, isAdmin, async (req, res) => {
  try {
    // Fatture
    const invoices = (await pool.query(`
      SELECT
        TO_CHAR(invoice_date, 'YYYY-MM') AS ym,
        SUM(total_gross)::numeric AS total
      FROM invoices
      WHERE deleted_at IS NULL
        AND invoice_date >= CURRENT_DATE - INTERVAL '12 months'
      GROUP BY ym
    `)).rows;

    // Ordini
    const orders = (await pool.query(`
      SELECT
        TO_CHAR(order_date, 'YYYY-MM') AS ym,
        SUM(total_gross)::numeric AS total
      FROM orders
      WHERE deleted_at IS NULL
        AND order_date >= CURRENT_DATE - INTERVAL '12 months'
      GROUP BY ym
    `)).rows;

    // Vendite banco
    const counter = (await pool.query(`
      SELECT
        TO_CHAR(sale_date, 'YYYY-MM') AS ym,
        SUM(total_gross)::numeric AS total
      FROM counter_sales
      WHERE deleted_at IS NULL
        AND sale_date >= CURRENT_DATE - INTERVAL '12 months'
      GROUP BY ym
    `)).rows;

    // Unisci per mese
    const months = {};
    const today = new Date();

    for (let i = 11; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('it-IT', { month: 'short', year: '2-digit' });
      months[ym] = { ym, label, invoices: 0, orders: 0, counter: 0, total: 0 };
    }

    for (const r of invoices) {
      if (months[r.ym]) {
        months[r.ym].invoices = parseFloat(r.total);
        months[r.ym].total += parseFloat(r.total);
      }
    }
    for (const r of orders) {
      if (months[r.ym]) {
        months[r.ym].orders = parseFloat(r.total);
        months[r.ym].total += parseFloat(r.total);
      }
    }
    for (const r of counter) {
      if (months[r.ym]) {
        months[r.ym].counter = parseFloat(r.total);
        months[r.ym].total += parseFloat(r.total);
      }
    }

    res.json({ success: true, revenue: Object.values(months) });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/stats/top-products - Top 5 prodotti venduti
router.get('/top-products', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        product_id,
        product_code,
        product_name,
        SUM(quantity)::numeric AS total_quantity,
        SUM(total_gross_line)::numeric AS total_revenue
      FROM (
        SELECT product_id, product_code, product_name,
               quantity_ordered AS quantity,
               total_gross_line
        FROM order_lines ol
        JOIN orders o ON o.id = ol.order_id
        WHERE o.deleted_at IS NULL
          AND o.order_date >= CURRENT_DATE - INTERVAL '12 months'

        UNION ALL

        SELECT product_id, product_code, product_name,
               quantity,
               total_gross_line
        FROM counter_sale_lines csl
        JOIN counter_sales cs ON cs.id = csl.sale_id
        WHERE cs.deleted_at IS NULL
          AND cs.sale_date >= CURRENT_DATE - INTERVAL '12 months'
      ) AS all_sales
      GROUP BY product_id, product_code, product_name
      ORDER BY total_quantity DESC
      LIMIT 5
    `);

    res.json({ success: true, products: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/stats/top-clients - Top 5 clienti per fatturato
router.get('/top-clients', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        o.client_id,
        c.company_name AS client_name,
        COUNT(DISTINCT o.id) AS orders_count,
        SUM(o.total_gross)::numeric AS total_revenue
      FROM orders o
      JOIN clients c ON c.id = o.client_id
      WHERE o.deleted_at IS NULL
        AND o.order_date >= CURRENT_DATE - INTERVAL '12 months'
      GROUP BY o.client_id, c.company_name
      ORDER BY total_revenue DESC
      LIMIT 5
    `);

    res.json({ success: true, clients: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;