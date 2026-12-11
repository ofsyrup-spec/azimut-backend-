// routes/clientPortal.js
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate } = require('../middleware/auth');

// Helper per ottenere il ruolo del cliente in modo sicuro
async function getClientRoleId(userId) {
  try {
    const res = await pool.query(`
      SELECT r.id 
      FROM user_roles ur 
      JOIN roles r ON ur.role_id = r.id 
      WHERE ur.user_id = $1 LIMIT 1
    `, [userId]);
    if (res.rowCount > 0) return res.rows[0].id;
    
    // Fallback: se l'utente ha un ruolo testuale
    const userRes = await pool.query('SELECT role FROM users WHERE id = $1', [userId]);
    const roleName = userRes.rows[0]?.role;
    if (roleName) {
      const roleRes = await pool.query('SELECT id FROM roles WHERE name = $1', [roleName]);
      if (roleRes.rowCount > 0) return roleRes.rows[0].id;
    }
    return null;
  } catch (err) {
    console.error('Errore getClientRoleId:', err.message);
    return null;
  }
}

// ============================================================
// GET /api/client/products - Catalogo prodotti
// ============================================================
router.get('/products', authenticate, async (req, res) => {
  try {
    const { category_id, search, brand, model, price_min, price_max } = req.query;
    const userId = req.user.id;
    const roleId = await getClientRoleId(userId);

    let defaultDiscount = 0;
    if (roleId) {
      const roleRes = await pool.query('SELECT default_discount FROM client_roles WHERE id = $1', [roleId]);
      if (roleRes.rows.length > 0) defaultDiscount = parseFloat(roleRes.rows[0].default_discount) || 0;
    }

    let query = `
      SELECT p.id, p.code, p.name, p.description, p.category_id, p.brand, p.model,
             p.image_url, p.base_price, p.vat_rate, p.unit, p.is_published,
             COALESCE(i.quantity, 0) AS stock, c.name AS category_name,
             COALESCE(pr.price, NULL) AS role_price, COALESCE(pr.discount_percent, NULL) AS role_discount,
             (SELECT COUNT(*) FROM product_variants WHERE product_id = p.id AND is_active = TRUE) AS variants_count
      FROM products p
      LEFT JOIN inventory i ON i.product_id = p.id
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN prices_by_role pr ON pr.product_id = p.id AND pr.role_id = $1 AND pr.is_active = TRUE
      WHERE p.is_active = TRUE AND p.is_published = TRUE AND p.deleted_at IS NULL
    `;
    const params = [roleId];

    if (search) { query += ` AND (p.name ILIKE $${params.length + 1} OR p.code ILIKE $${params.length + 1})`; params.push(`%${search}%`); }
    if (category_id) { query += ` AND (p.category_id = $${params.length + 1} OR p.category_id IN (SELECT id FROM categories WHERE parent_id = $${params.length + 1}))`; params.push(category_id); }
    if (brand) { query += ` AND p.brand = $${params.length + 1}`; params.push(brand); }
    if (price_min !== undefined && price_min !== '') { query += ` AND p.base_price >= $${params.length + 1}`; params.push(Number(price_min)); }
    if (price_max !== undefined && price_max !== '') { query += ` AND p.base_price <= $${params.length + 1}`; params.push(Number(price_max)); }

    query += ' ORDER BY p.name LIMIT 100';

    const result = await pool.query(query, params);

    const products = result.rows.map((p) => {
      const basePrice = parseFloat(p.base_price || 0);
      let finalPrice = basePrice; let discountPercent = defaultDiscount;
      if (p.role_price !== null) { finalPrice = parseFloat(p.role_price); discountPercent = p.role_discount !== null ? parseFloat(p.role_discount) : 0; }
      else if (defaultDiscount > 0) { finalPrice = basePrice * (1 - defaultDiscount / 100); }
      return {
        id: p.id, code: p.code, name: p.name, description: p.description,
        category_id: p.category_id, category_name: p.category_name, brand: p.brand, model: p.model,
        image_url: p.image_url, unit: p.unit, vat_rate: p.vat_rate, stock: p.stock,
        base_price: basePrice, final_price: Math.round(finalPrice * 100) / 100,
        discount_percent: discountPercent, has_role_price: p.role_price !== null,
        has_variants: parseInt(p.variants_count || 0) > 0, variants_count: parseInt(p.variants_count || 0)
      };
    });

    res.json({ success: true, products });
  } catch (error) {
    console.error('[GET /client/products]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/client/products/:id
// ============================================================
router.get('/products/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    const roleId = await getClientRoleId(userId);

    let defaultDiscount = 0;
    if (roleId) {
      const roleRes = await pool.query('SELECT default_discount FROM client_roles WHERE id = $1', [roleId]);
      if (roleRes.rows.length > 0) defaultDiscount = parseFloat(roleRes.rows[0].default_discount) || 0;
    }

    const result = await pool.query(`
      SELECT p.id, p.code, p.name, p.description, p.category_id, p.brand, p.model,
             p.image_url, p.base_price, p.vat_rate, p.unit, p.is_published,
             COALESCE(i.quantity, 0) AS stock, c.name AS category_name,
             COALESCE(pr.price, NULL) AS role_price, COALESCE(pr.discount_percent, NULL) AS role_discount
      FROM products p
      LEFT JOIN inventory i ON i.product_id = p.id
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN prices_by_role pr ON pr.product_id = p.id AND pr.role_id = $1 AND pr.is_active = TRUE
      WHERE p.id = $2 AND p.is_active = TRUE AND p.is_published = TRUE AND p.deleted_at IS NULL
    `, [roleId, id]);

    if (result.rows.length === 0) return res.status(404).json({ success: false, message: 'Articolo non trovato' });
    const p = result.rows[0];

    const variantsRes = await pool.query(`
      SELECT pv.id, pv.sku, pv.variant_label, pv.price_net, pv.price_gross, pv.image_url, pv.supplier_price,
        po.name AS option_name, pov.value AS option_value,
        f.name AS fabric_name, f.image_url AS fabric_image
      FROM product_variants pv
      LEFT JOIN variant_option_values vov ON vov.variant_id = pv.id
      LEFT JOIN product_options po ON po.id = vov.option_id
      LEFT JOIN product_option_values pov ON pov.id = vov.option_value_id
      LEFT JOIN fabrics f ON f.id = pov.fabric_id
      WHERE pv.product_id = $1 AND pv.is_active = TRUE
      ORDER BY pv.id
    `, [id]);

    const variants = [];
    const variantMap = {};
    variantsRes.rows.forEach(row => {
      if (!variantMap[row.id]) {
        variantMap[row.id] = { id: row.id, sku: row.sku, variant_label: row.variant_label, price_net: row.price_net, price_gross: row.price_gross, image_url: row.image_url, supplier_price: row.supplier_price, options: [] };
        variants.push(variantMap[row.id]);
      }
      if (row.option_name) {
        variantMap[row.id].options.push({ option_name: row.option_name, option_value: row.option_value, fabric_name: row.fabric_name, fabric_image: row.fabric_image });
      }
    });

    const basePrice = parseFloat(p.base_price || 0);
    let finalPrice = basePrice; let discountPercent = defaultDiscount;
    if (p.role_price !== null) { finalPrice = parseFloat(p.role_price); discountPercent = p.role_discount !== null ? parseFloat(p.role_discount) : 0; }
    else if (defaultDiscount > 0) { finalPrice = basePrice * (1 - defaultDiscount / 100); }

    const product = {
      id: p.id, code: p.code, name: p.name, description: p.description, category_id: p.category_id, category_name: p.category_name,
      brand: p.brand, model: p.model, image_url: p.image_url, unit: p.unit, vat_rate: p.vat_rate, stock: p.stock,
      base_price: basePrice, final_price: Math.round(finalPrice * 100) / 100, discount_percent: discountPercent,
      has_role_price: p.role_price !== null, variants
    };

    res.json({ success: true, product });
  } catch (error) {
    console.error('[GET /client/products/:id]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/client/categories/tree - Categorie ad albero per il menu
// ============================================================
router.get('/categories/tree', authenticate, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, name, parent_id 
      FROM categories 
      WHERE is_published = TRUE 
      ORDER BY name ASC
    `);
    
    const categories = result.rows;
    const tree = [];
    const map = {};

    categories.forEach(cat => {
      map[cat.id] = { ...cat, children: [] };
    });

    categories.forEach(cat => {
      if (cat.parent_id && map[cat.parent_id]) {
        map[cat.parent_id].children.push(map[cat.id]);
      } else {
        tree.push(map[cat.id]);
      }
    });

    res.json({ success: true, tree });
  } catch (error) {
    console.error('[GET /client/categories/tree]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/client/search - Ricerca rapida dal menu
// ============================================================
router.get('/search', authenticate, async (req, res) => {
  try {
    const { q } = req.query;
    if (!q || q.length < 2) return res.json({ success: true, products: [] });

    const result = await pool.query(`
      SELECT id, code, name, base_price, image_url
      FROM products
      WHERE is_published = TRUE AND deleted_at IS NULL
      AND (name ILIKE $1 OR code ILIKE $1)
      LIMIT 10
    `, [`%${q}%`]);

    res.json({ success: true, products: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/client/slides - Carosello
// ============================================================
router.get('/slides', authenticate, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, title, image_url, is_active 
      FROM homepage_slides 
      WHERE is_active = TRUE
    `);
    res.json({ success: true, slides: result.rows });
  } catch (error) {
    console.error('[GET /client/slides]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/client/featured - Vetrina
// ============================================================
router.get('/featured', authenticate, async (req, res) => {
  try {
    const userId = req.user.id;
    const roleId = await getClientRoleId(userId);

    let defaultDiscount = 0;
    if (roleId) {
      const roleRes = await pool.query('SELECT default_discount FROM client_roles WHERE id = $1', [roleId]);
      if (roleRes.rows.length > 0) defaultDiscount = parseFloat(roleRes.rows[0].default_discount) || 0;
    }

    let result = await pool.query(`
      SELECT p.id, p.code, p.name, p.description, p.category_id, p.brand, p.model,
             p.image_url, p.base_price, p.vat_rate, p.unit, p.is_published,
             COALESCE(i.quantity, 0) AS stock, c.name AS category_name,
             COALESCE(pr.price, NULL) AS role_price, COALESCE(pr.discount_percent, NULL) AS role_discount,
             (SELECT COUNT(*) FROM product_variants WHERE product_id = p.id AND is_active = TRUE) AS variants_count
      FROM products p
      LEFT JOIN inventory i ON i.product_id = p.id
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN prices_by_role pr ON pr.product_id = p.id AND pr.role_id = $1 AND pr.is_active = TRUE
      WHERE p.is_active = TRUE AND p.is_published = TRUE AND p.deleted_at IS NULL AND p.is_featured = TRUE
      ORDER BY p.featured_order, p.id LIMIT 9
    `, [roleId]);

    if (result.rowCount === 0) {
      result = await pool.query(`
        SELECT p.id, p.code, p.name, p.description, p.category_id, p.brand, p.model,
               p.image_url, p.base_price, p.vat_rate, p.unit, p.is_published,
               COALESCE(i.quantity, 0) AS stock, c.name AS category_name,
               COALESCE(pr.price, NULL) AS role_price, COALESCE(pr.discount_percent, NULL) AS role_discount,
               (SELECT COUNT(*) FROM product_variants WHERE product_id = p.id AND is_active = TRUE) AS variants_count
        FROM products p
        LEFT JOIN inventory i ON i.product_id = p.id
        LEFT JOIN categories c ON c.id = p.category_id
        LEFT JOIN prices_by_role pr ON pr.product_id = p.id AND pr.role_id = $1 AND pr.is_active = TRUE
        WHERE p.is_active = TRUE AND p.is_published = TRUE AND p.deleted_at IS NULL
        ORDER BY p.created_at DESC LIMIT 9
      `, [roleId]);
    }

    const products = result.rows.map((p) => {
      const basePrice = parseFloat(p.base_price || 0);
      let finalPrice = basePrice; let discountPercent = defaultDiscount;
      if (p.role_price !== null) { finalPrice = parseFloat(p.role_price); discountPercent = p.role_discount !== null ? parseFloat(p.role_discount) : 0; }
      else if (defaultDiscount > 0) { finalPrice = basePrice * (1 - defaultDiscount / 100); }
      return {
        id: p.id, code: p.code, name: p.name, description: p.description,
        category_id: p.category_id, category_name: p.category_name, brand: p.brand, model: p.model,
        image_url: p.image_url, unit: p.unit, vat_rate: p.vat_rate, stock: p.stock,
        base_price: basePrice, final_price: Math.round(finalPrice * 100) / 100,
        discount_percent: discountPercent, has_role_price: p.role_price !== null,
        has_variants: parseInt(p.variants_count || 0) > 0, variants_count: parseInt(p.variants_count || 0)
      };
    });

    res.json({ success: true, products });
  } catch (error) {
    console.error('[GET /client/featured]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// CARRELLO E ORDINI
// ============================================================
router.get('/cart', authenticate, async (req, res) => {
  try {
    const userId = req.user.id;
    const roleId = await getClientRoleId(userId);

    let defaultDiscount = 0;
    if (roleId) {
      const roleRes = await pool.query('SELECT default_discount FROM client_roles WHERE id = $1', [roleId]);
      if (roleRes.rows.length > 0) defaultDiscount = parseFloat(roleRes.rows[0].default_discount) || 0;
    }

    const result = await pool.query(`
      SELECT ci.id, ci.product_id, ci.quantity, ci.variant_id,
             p.name, p.code, p.image_url, p.base_price, p.vat_rate,
             COALESCE(i.quantity, 0) AS stock,
             COALESCE(pr.price, NULL) AS role_price, COALESCE(pr.discount_percent, NULL) AS role_discount,
             v.variant_label, v.price_net AS variant_price_net, v.price_gross AS variant_price_gross,
             v.image_url AS variant_image_url
      FROM cart_items ci
      JOIN products p ON p.id = ci.product_id
      LEFT JOIN inventory i ON i.product_id = p.id
      LEFT JOIN prices_by_role pr ON pr.product_id = p.id AND pr.role_id = $2 AND pr.is_active = TRUE
      LEFT JOIN product_variants v ON v.id = ci.variant_id
      WHERE ci.user_id = $1 AND p.is_active = TRUE AND p.deleted_at IS NULL
      ORDER BY ci.added_at DESC
    `, [userId, roleId]);

    const items = result.rows.map((it) => {
      const basePrice = parseFloat(it.base_price || 0);
      let finalPrice = basePrice;
      let discountPercent = defaultDiscount;

      if (it.variant_id) {
        finalPrice = parseFloat(it.variant_price_net) || 0;
        if (it.role_price !== null && basePrice > 0) {
          const ratio = parseFloat(it.role_price) / basePrice;
          finalPrice = finalPrice * ratio;
        }
      } else {
        if (it.role_price !== null) {
          finalPrice = parseFloat(it.role_price);
          discountPercent = it.role_discount !== null ? parseFloat(it.role_discount) : 0;
        } else if (defaultDiscount > 0) {
          finalPrice = basePrice * (1 - defaultDiscount / 100);
        }
      }

      return {
        id: it.id, product_id: it.product_id, variant_id: it.variant_id,
        name: it.name, code: it.code, image_url: it.image_url,
        variant_label: it.variant_label, variant_image_url: it.variant_image_url,
        quantity: it.quantity, base_price: basePrice,
        final_price: Math.round(finalPrice * 100) / 100,
        discount_percent: discountPercent, vat_rate: it.vat_rate, stock: it.stock
      };
    });

    res.json({ success: true, items, items_count: items.length });
  } catch (error) {
    console.error('[GET /client/cart]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post('/cart', authenticate, async (req, res) => {
  try {
    const { product_id, quantity, variant_id } = req.body;
    const userId = req.user.id;
    const existing = await pool.query(
      'SELECT id, quantity FROM cart_items WHERE user_id = $1 AND product_id = $2 AND (variant_id = $3 OR (variant_id IS NULL AND $3 IS NULL))',
      [userId, product_id, variant_id || null]
    );
    if (existing.rows.length > 0) {
      await pool.query('UPDATE cart_items SET quantity = quantity + $1 WHERE id = $2', [quantity || 1, existing.rows[0].id]);
    } else {
      await pool.query('INSERT INTO cart_items (user_id, product_id, variant_id, quantity) VALUES ($1, $2, $3, $4)', [userId, product_id, variant_id || null, quantity || 1]);
    }
    res.json({ success: true, message: 'Aggiunto al carrello' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.put('/cart/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const { quantity } = req.body;
    await pool.query('UPDATE cart_items SET quantity = $1 WHERE id = $2 AND user_id = $3', [quantity, id, req.user.id]);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.delete('/cart/:id', authenticate, async (req, res) => {
  try {
    await pool.query('DELETE FROM cart_items WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.delete('/cart', authenticate, async (req, res) => {
  try {
    await pool.query('DELETE FROM cart_items WHERE user_id = $1', [req.user.id]);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post('/checkout', authenticate, async (req, res) => {
  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');
    const userId = req.user.id;
    const userRes = await dbClient.query('SELECT role, username, email, company_name FROM users WHERE id = $1', [userId]);
    const roleId = await getClientRoleId(userId);

    let defaultDiscount = 0;
    if (roleId) {
      const roleRes = await dbClient.query('SELECT default_discount FROM client_roles WHERE id = $1', [roleId]);
      if (roleRes.rows.length > 0) defaultDiscount = parseFloat(roleRes.rows[0].default_discount) || 0;
    }

    const cartResult = await dbClient.query(`
      SELECT ci.id, ci.product_id, ci.quantity, ci.variant_id,
             p.name, p.code, p.vat_rate, p.base_price,
             COALESCE(pr.price, NULL) AS role_price, COALESCE(pr.discount_percent, NULL) AS role_discount,
             v.variant_label, v.price_net AS variant_price_net, v.price_gross AS variant_price_gross
      FROM cart_items ci
      JOIN products p ON p.id = ci.product_id
      LEFT JOIN prices_by_role pr ON pr.product_id = p.id AND pr.role_id = $2 AND pr.is_active = TRUE
      LEFT JOIN product_variants v ON v.id = ci.variant_id
      WHERE ci.user_id = $1 AND p.is_active = TRUE AND p.deleted_at IS NULL
    `, [userId, roleId]);

    if (cartResult.rowCount === 0) { await dbClient.query('ROLLBACK'); return res.status(400).json({ success: false, message: 'Il carrello è vuoto' }); }

    let subtotalNet = 0; let totalIva = 0;
    const preparedLines = cartResult.rows.map((it) => {
      const basePrice = parseFloat(it.base_price || 0);
      let unitGross = basePrice; let variantLabel = null;

      if (it.variant_id) {
        unitGross = parseFloat(it.variant_price_gross) || 0;
        variantLabel = it.variant_label;
      } else {
        if (it.role_price !== null) {
          unitGross = parseFloat(it.role_price);
        } else if (defaultDiscount > 0) {
          unitGross = basePrice * (1 - defaultDiscount / 100);
        }
      }

      const ivaRate = parseFloat(it.vat_rate || 22);
      const unitNet = unitGross / (1 + ivaRate / 100);
      const lineNet = unitNet * it.quantity;
      const lineIva = lineNet * (ivaRate / 100);

      subtotalNet += lineNet;
      totalIva += lineIva;

      return {
        product_id: it.product_id, variant_id: it.variant_id,
        product_name: it.name + (variantLabel ? ` (${variantLabel})` : ''),
        product_code: it.code,
        quantity: it.quantity, unit_price: unitGross, unit_net_price: Math.round(unitNet * 100) / 100,
        vat_rate: ivaRate, total_net_line: Math.round(lineNet * 100) / 100, total_gross_line: Math.round((lineNet + lineIva) * 100) / 100
      };
    });

    const totalGross = subtotalNet + totalIva;
    const orderNumber = `ORD-${Date.now()}`;

    const orderRes = await dbClient.query(`
      INSERT INTO orders (order_number, client_id, status, subtotal_net, iva_amount, total_gross, created_by)
      VALUES ($1, $2, 'bozza', $3, $4, $5, $6) RETURNING id
    `, [orderNumber, userId, Math.round(subtotalNet * 100) / 100, Math.round(totalIva * 100) / 100, Math.round(totalGross * 100) / 100, userId]);

    const orderId = orderRes.rows[0].id;

    for (const line of preparedLines) {
      await dbClient.query(`
        INSERT INTO order_lines (order_id, product_id, variant_id, product_name, product_code, quantity, unit_price, unit_net_price, vat_rate, total_net_line, total_gross_line)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      `, [orderId, line.product_id, line.variant_id, line.product_name, line.product_code, line.quantity, line.unit_price, line.unit_net_price, line.vat_rate, line.total_net_line, line.total_gross_line]);
    }

    await dbClient.query('DELETE FROM cart_items WHERE user_id = $1', [userId]);
    await dbClient.query('COMMIT');

    res.json({ success: true, message: 'Ordine creato con successo', order_id: orderId, order_number: orderNumber });
  } catch (error) {
    await dbClient.query('ROLLBACK');
    console.error('[POST /client/checkout]', error.message);
    res.status(500).json({ success: false, error: error.message });
  } finally {
    dbClient.release();
  }
});

router.get('/orders', authenticate, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT o.id, o.order_number, o.order_date, o.status, o.total_gross,
             (SELECT COUNT(*) FROM order_lines WHERE order_id = o.id) AS lines_count
      FROM orders o
      WHERE o.client_id = $1
      ORDER BY o.created_at DESC
    `, [req.user.id]);
    res.json({ success: true, orders: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.get('/orders/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const orderRes = await pool.query('SELECT * FROM orders WHERE id = $1 AND client_id = $2', [id, req.user.id]);
    if (orderRes.rows.length === 0) return res.status(404).json({ success: false, message: 'Ordine non trovato' });

    const linesRes = await pool.query('SELECT * FROM order_lines WHERE order_id = $1', [id]);
    res.json({ success: true, order: orderRes.rows[0], lines: linesRes.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.get('/invoices', authenticate, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, invoice_number, invoice_date, total_gross, payment_status
      FROM invoices
      WHERE client_id = $1
      ORDER BY created_at DESC
    `, [req.user.id]);
    res.json({ success: true, invoices: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.get('/quotes', authenticate, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, quote_number, quote_date, total_gross, status
      FROM quotes
      WHERE client_id = $1
      ORDER BY created_at DESC
    `, [req.user.id]);
    res.json({ success: true, quotes: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;