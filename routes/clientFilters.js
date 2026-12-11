// routes/clientFilters.js
// Filtri avanzati catalogo cliente: marca, modello, prezzo + ordinamento
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate } = require('../middleware/auth');

// ---------------------------------------------
// Middleware: solo clienti autenticati
// ---------------------------------------------
const isClient = (req, res, next) => {
  if (req.user.role !== 'cliente') {
    return res.status(403).json({ success: false, message: 'Accesso riservato ai clienti' });
  }
  next();
};

// ---------------------------------------------
// Condizioni comuni di visibilità prodotti
// ---------------------------------------------
const visibleConditions = `
  p.deleted_at IS NULL
  AND p.is_active = true
  AND (p.is_published = true OR p.is_published IS NULL)
  AND (p.rejected IS NULL OR p.rejected = false)
`;

// ---------------------------------------------
// GET /api/client/filters/facets
// Ritorna marche, modelli, range prezzo disponibili
// Query opzionale: ?category_id=X
// ---------------------------------------------
router.get('/facets', authenticate, isClient, async (req, res) => {
  try {
    const { category_id } = req.query;

    const params = [];
    let where = `WHERE ${visibleConditions}`;

    if (category_id) {
      params.push(category_id);
      where += ` AND (p.category_id = $${params.length}
                   OR p.category_id IN (
                     SELECT id FROM categories WHERE parent_id = $${params.length}
                   ))`;
    }

    // --- Marche ---
    const brandsQ = await pool.query(`
      SELECT p.brand AS value, COUNT(*)::int AS count
      FROM products p
      ${where}
        AND p.brand IS NOT NULL AND p.brand <> ''
      GROUP BY p.brand
      ORDER BY p.brand ASC
    `, params);

    // --- Modelli (model + compatible_models[]) ---
    const modelsQ = await pool.query(`
      SELECT value, SUM(count)::int AS count FROM (
        SELECT p.model AS value, COUNT(*)::int AS count
        FROM products p
        ${where}
          AND p.model IS NOT NULL AND p.model <> ''
        GROUP BY p.model
        UNION ALL
        SELECT unnest(p.compatible_models) AS value, COUNT(*)::int AS count
        FROM products p
        ${where}
          AND p.compatible_models IS NOT NULL
          AND array_length(p.compatible_models, 1) > 0
        GROUP BY value
      ) t
      GROUP BY value
      ORDER BY value ASC
    `, params);

    // --- Range prezzo (base_price) ---
    const priceQ = await pool.query(`
      SELECT
        COALESCE(MIN(p.base_price), 0)::float AS min,
        COALESCE(MAX(p.base_price), 0)::float AS max
      FROM products p
      ${where}
        AND p.base_price IS NOT NULL
        AND p.base_price > 0
    `, params);

    res.json({
      success: true,
      brands: brandsQ.rows,
      models: modelsQ.rows,
      price_range: priceQ.rows[0] || { min: 0, max: 0 },
    });
  } catch (err) {
    console.error('❌ /client/filters/facets:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// ---------------------------------------------
// GET /api/client/filters/products
// Lista prodotti filtrati + ordinati + paginati
//
// Query params:
//   category_id, brand, model,
//   price_min, price_max,
//   sort = name_asc | name_desc | price_asc | price_desc | newest
//   page = 1, limit = 24
// ---------------------------------------------
router.get('/products', authenticate, isClient, async (req, res) => {
  try {
    const {
      category_id,
      brand,
      model,
      price_min,
      price_max,
      sort = 'newest',
      page = 1,
      limit = 24,
    } = req.query;

    const params = [];
    let where = `WHERE ${visibleConditions}`;

    // --- Categoria (incluse sottocategorie) ---
    if (category_id) {
      params.push(category_id);
      where += ` AND (p.category_id = $${params.length}
                   OR p.category_id IN (
                     SELECT id FROM categories WHERE parent_id = $${params.length}
                   ))`;
    }

    // --- Marca ---
    if (brand) {
      params.push(brand);
      where += ` AND p.brand = $${params.length}`;
    }

    // --- Modello (model oppure compatible_models[]) ---
    if (model) {
      params.push(model);
      where += ` AND (
        p.model = $${params.length}
        OR $${params.length} = ANY(p.compatible_models)
      )`;
    }

    // --- Prezzo min ---
    if (price_min !== undefined && price_min !== '') {
      params.push(Number(price_min));
      where += ` AND p.base_price >= $${params.length}`;
    }

    // --- Prezzo max ---
    if (price_max !== undefined && price_max !== '') {
      params.push(Number(price_max));
      where += ` AND p.base_price <= $${params.length}`;
    }

    // --- Ordinamento ---
    const sortMap = {
      name_asc:   'p.name ASC',
      name_desc:  'p.name DESC',
      price_asc:  'p.base_price ASC NULLS LAST',
      price_desc: 'p.base_price DESC NULLS LAST',
      newest:     'p.created_at DESC',
    };
    const orderBy = sortMap[sort] || sortMap.newest;

    // --- Paginazione ---
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 24));
    const offset = (pageNum - 1) * limitNum;

    // --- Query dati ---
    const dataQ = await pool.query(`
      SELECT
        p.id, p.code, p.name, p.description,
        p.brand, p.model, p.compatible_models,
        p.base_price, p.image_url, p.image_path,
        p.category_id, c.name AS category_name,
        p.vat_rate, p.unit,
        p.is_available, p.created_at
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      ${where}
      ORDER BY ${orderBy}
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `, [...params, limitNum, offset]);

    // --- Conteggio totale ---
    const countQ = await pool.query(`
      SELECT COUNT(*)::int AS total
      FROM products p
      ${where}
    `, params);

    const total = countQ.rows[0].total;

    res.json({
      success: true,
      items: dataQ.rows,
      total,
      page: pageNum,
      limit: limitNum,
      pages: Math.ceil(total / limitNum),
    });
  } catch (err) {
    console.error('❌ /client/filters/products:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;