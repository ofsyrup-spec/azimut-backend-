// routes/favorites.js
// Preferiti cliente: manuali (⭐) + automatici (acquistati ≥2 volte)
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate } = require('../middleware/auth');

const isClient = (req, res, next) => {
  if (req.user.role !== 'cliente') {
    return res.status(403).json({ success: false, message: 'Accesso riservato ai clienti' });
  }
  next();
};

// Recupera info cliente dall'user_id
const getClientInfo = async (userId) => {
  const result = await pool.query(`
    SELECT c.*, r.name AS role_name, r.color AS role_color
    FROM clients c
    LEFT JOIN client_roles r ON r.id = c.role_id
    WHERE c.user_id = $1 AND c.is_active = TRUE AND c.deleted_at IS NULL
  `, [userId]);
  return result.rows[0] || null;
};

// ---------------------------------------------
// GET /api/favorites
// Ritorna:
//   favorites: [prodotti salvati manualmente]
//   frequent:  [prodotti acquistati ≥2 volte, calcolati al volo]
// ---------------------------------------------
router.get('/', authenticate, isClient, async (req, res) => {
  try {
    const client = await getClientInfo(req.user.id);
    if (!client) {
      return res.status(404).json({ success: false, message: 'Cliente non trovato' });
    }

    const roleId = client.role_id;
    const defaultDiscount = parseFloat(client.default_discount || 0);

    // --- 1) Preferiti manuali ---
    const favResult = await pool.query(`
      SELECT
        f.id AS favorite_id,
        f.created_at AS favorited_at,
        p.id, p.code, p.name, p.description, p.image_url,
        p.base_price, p.vat_rate, p.unit, p.brand, p.model,
        COALESCE(i.quantity, 0) AS stock,
        COALESCE(pr.price, NULL) AS role_price,
        COALESCE(pr.discount_percent, NULL) AS role_discount,
        (SELECT COUNT(*) FROM product_variants
         WHERE product_id = p.id AND is_active = TRUE) AS variants_count
      FROM favorites f
      JOIN products p ON p.id = f.product_id
      LEFT JOIN inventory i ON i.product_id = p.id
      LEFT JOIN prices_by_role pr ON pr.product_id = p.id
        AND pr.role_id = $2 AND pr.is_active = TRUE
      WHERE f.user_id = $1
        AND p.is_active = TRUE
        AND p.is_published = TRUE
        AND p.deleted_at IS NULL
      ORDER BY f.created_at DESC
    `, [req.user.id, roleId]);

    const favorites = favResult.rows.map((p) => {
      const basePrice = parseFloat(p.base_price || 0);
      let finalPrice = basePrice;
      let discountPercent = defaultDiscount;

      if (p.role_price !== null) {
        finalPrice = parseFloat(p.role_price);
        discountPercent = p.role_discount !== null ? parseFloat(p.role_discount) : 0;
      } else if (defaultDiscount > 0) {
        finalPrice = basePrice * (1 - defaultDiscount / 100);
      }

      return {
        favorite_id: p.favorite_id,
        favorited_at: p.favorited_at,
        id: p.id,
        code: p.code,
        name: p.name,
        description: p.description,
        image_url: p.image_url,
        unit: p.unit,
        vat_rate: p.vat_rate,
        brand: p.brand,
        model: p.model,
        stock: p.stock,
        base_price: basePrice,
        final_price: Math.round(finalPrice * 100) / 100,
        discount_percent: discountPercent,
        has_variants: parseInt(p.variants_count || 0) > 0,
        variants_count: parseInt(p.variants_count || 0),
      };
    });

    // --- 2) Acquistati ≥ 2 volte (ordini + preventivi + fatture) ---
    const freqResult = await pool.query(`
      WITH acquisti AS (
        -- Ordini
        SELECT ol.product_id, COUNT(*)::int AS volte
        FROM order_lines ol
        JOIN orders o ON o.id = ol.order_id
        WHERE o.client_id = $1
          AND o.deleted_at IS NULL
          AND ol.product_id IS NOT NULL
        GROUP BY ol.product_id

        UNION ALL

        -- Preventivi
        SELECT ql.product_id, COUNT(*)::int AS volte
        FROM quote_lines ql
        JOIN quotes q ON q.id = ql.quote_id
        WHERE q.client_id = $1
          AND q.deleted_at IS NULL
          AND ql.product_id IS NOT NULL
        GROUP BY ql.product_id

        UNION ALL

        -- Fatture
        SELECT il.product_id, COUNT(*)::int AS volte
        FROM invoice_lines il
        JOIN invoices inv ON inv.id = il.invoice_id
        WHERE inv.client_id = $1
          AND inv.deleted_at IS NULL
          AND il.product_id IS NOT NULL
        GROUP BY il.product_id
      ),
      totals AS (
        SELECT product_id, SUM(volte)::int AS total_volte
        FROM acquisti
        GROUP BY product_id
        HAVING SUM(volte) >= 2
      )
      SELECT
        t.total_volte,
        p.id, p.code, p.name, p.description, p.image_url,
        p.base_price, p.vat_rate, p.unit, p.brand, p.model,
        COALESCE(i.quantity, 0) AS stock,
        COALESCE(pr.price, NULL) AS role_price,
        COALESCE(pr.discount_percent, NULL) AS role_discount,
        (SELECT COUNT(*) FROM product_variants
         WHERE product_id = p.id AND is_active = TRUE) AS variants_count
      FROM totals t
      JOIN products p ON p.id = t.product_id
      LEFT JOIN inventory i ON i.product_id = p.id
      LEFT JOIN prices_by_role pr ON pr.product_id = p.id
        AND pr.role_id = $2 AND pr.is_active = TRUE
      WHERE p.is_active = TRUE
        AND p.is_published = TRUE
        AND p.deleted_at IS NULL
      ORDER BY t.total_volte DESC, p.name ASC
      LIMIT 50
    `, [client.id, roleId]);

    const frequent = freqResult.rows.map((p) => {
      const basePrice = parseFloat(p.base_price || 0);
      let finalPrice = basePrice;
      let discountPercent = defaultDiscount;

      if (p.role_price !== null) {
        finalPrice = parseFloat(p.role_price);
        discountPercent = p.role_discount !== null ? parseFloat(p.role_discount) : 0;
      } else if (defaultDiscount > 0) {
        finalPrice = basePrice * (1 - defaultDiscount / 100);
      }

      return {
        purchase_count: p.total_volte,
        id: p.id,
        code: p.code,
        name: p.name,
        description: p.description,
        image_url: p.image_url,
        unit: p.unit,
        vat_rate: p.vat_rate,
        brand: p.brand,
        model: p.model,
        stock: p.stock,
        base_price: basePrice,
        final_price: Math.round(finalPrice * 100) / 100,
        discount_percent: discountPercent,
        has_variants: parseInt(p.variants_count || 0) > 0,
        variants_count: parseInt(p.variants_count || 0),
      };
    });

    res.json({
      success: true,
      favorites,
      frequent,
    });
  } catch (error) {
    console.error('❌ /favorites:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// ---------------------------------------------
// GET /api/favorites/ids
// Solo gli ID dei preferiti (per sapere quali prodotti hanno la stella)
// ---------------------------------------------
router.get('/ids', authenticate, isClient, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT product_id FROM favorites WHERE user_id = $1',
      [req.user.id]
    );
    res.json({
      success: true,
      product_ids: result.rows.map((r) => r.product_id),
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ---------------------------------------------
// POST /api/favorites
// Body: { product_id }
// ---------------------------------------------
router.post('/', authenticate, isClient, async (req, res) => {
  try {
    const { product_id } = req.body;

    if (!product_id) {
      return res.status(400).json({ success: false, message: 'product_id obbligatorio' });
    }

    // Verifica che il prodotto esista ed è visibile
    const p = await pool.query(`
      SELECT id FROM products
      WHERE id = $1
        AND is_active = TRUE
        AND is_published = TRUE
        AND deleted_at IS NULL
    `, [product_id]);

    if (p.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Prodotto non disponibile' });
    }

    await pool.query(`
      INSERT INTO favorites (user_id, product_id)
      VALUES ($1, $2)
      ON CONFLICT (user_id, product_id) DO NOTHING
    `, [req.user.id, product_id]);

    res.json({ success: true, message: 'Aggiunto ai preferiti' });
  } catch (error) {
    console.error('❌ POST /favorites:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// ---------------------------------------------
// DELETE /api/favorites/:productId
// ---------------------------------------------
router.delete('/:productId', authenticate, isClient, async (req, res) => {
  try {
    const { productId } = req.params;

    const result = await pool.query(
      'DELETE FROM favorites WHERE user_id = $1 AND product_id = $2 RETURNING id',
      [req.user.id, productId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Preferito non trovato' });
    }

    res.json({ success: true, message: 'Rimosso dai preferiti' });
  } catch (error) {
    console.error('❌ DELETE /favorites:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;