// routes/products.js
const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

// Configurazione Multer per upload immagini
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join('C:/uploads', 'products');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const ext = path.extname(file.originalname);
    cb(null, 'product-' + uniqueSuffix + ext);
  }
});
const upload = multer({ storage, limits: { fileSize: 10 * 1024 * 1024 } });

const toNull = (v) => (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) ? null : v;
const toFloat = (v) => { const n = parseFloat(v); return isNaN(n) ? null : n; };
const toInt = (v) => { const n = parseInt(v, 10); return isNaN(n) ? null : n; };

// ✅ FUNZIONE HELPER: Aggiorna i prezzi dell'articolo in base all'ultimo fornitore
const updateProductPriceFromSuppliers = async (client, productId) => {
  try {
    const lastSupplier = await client.query(
      'SELECT supplier_price, supplier_price_gross FROM product_suppliers WHERE product_id = $1 AND supplier_price IS NOT NULL ORDER BY id DESC LIMIT 1',
      [productId]
    );

    if (lastSupplier.rowCount > 0) {
      const netto = parseFloat(lastSupplier.rows[0].supplier_price) || 0;
      const lordo = parseFloat(lastSupplier.rows[0].supplier_price_gross) || (netto * 1.22);

      await client.query(`
        UPDATE products SET 
          base_price = $1, 
          supplier_price = $2, 
          supplier_price_gross = $3 
        WHERE id = $4
      `, [netto, netto, lordo, productId]);
    }
  } catch (err) {
    console.error('Errore aggiornamento prezzi:', err.message);
  }
};

// ✅ FUNZIONE HELPER: Controlla la scorta minima e genera una notifica
const checkLowStock = async (client, productId) => {
  try {
    const res = await client.query(`
      SELECT p.name, p.code, i.quantity, i.min_stock 
      FROM products p
      JOIN inventory i ON i.product_id = p.id
      WHERE p.id = $1
    `, [productId]);

    if (res.rowCount > 0) {
      const p = res.rows[0];
      const qty = parseFloat(p.quantity) || 0;
      const minStock = parseFloat(p.min_stock) || 5;

      if (qty <= minStock) {
        // Controlla se esiste già una notifica non letta per questo prodotto
        const existingNotif = await client.query(`
          SELECT id FROM notifications 
          WHERE type = 'low_stock' AND reference_id = $1 AND is_read = FALSE
        `, [productId]);

        if (existingNotif.rowCount === 0) {
          await client.query(`
            INSERT INTO notifications (type, title, message, reference_id, is_read)
            VALUES ('low_stock', $1, $2, $3, FALSE)
          `, [
            `Scorta minima raggiunta: ${p.name}`,
            `Il prodotto "${p.name}" (Cod. ${p.code}) ha solo ${qty} pezzi in magazzino (minimo: ${minStock}).`,
            productId
          ]);
        }
      }
    }
  } catch (err) {
    console.error('Errore controllo scorta:', err.message);
  }
};

// ============================================================
// GET /api/products - Lista prodotti
// ============================================================
router.get('/', authenticate, async (req, res) => {
  try {
    const { all, category_id, search, limit } = req.query;
    let query = `
      SELECT p.*, c.name as category_name, s.name as supplier_name,
             COALESCE(i.quantity, 0) as stock
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN suppliers s ON s.id = p.supplier_id
      LEFT JOIN inventory i ON i.product_id = p.id
      WHERE p.deleted_at IS NULL
    `;
    const params = [];

    if (!all) {
      query += ' AND p.is_active = TRUE AND p.is_published = TRUE';
    }
    if (category_id) {
      params.push(category_id);
      query += ` AND p.category_id = $${params.length}`;
    }
    if (search) {
      params.push(`%${search}%`);
      query += ` AND (p.name ILIKE $${params.length} OR p.code ILIKE $${params.length} OR p.barcode ILIKE $${params.length})`;
    }

    query += ' ORDER BY p.name';
    if (limit) query += ` LIMIT ${toInt(limit)}`;

    const result = await pool.query(query, params);
    res.json({ success: true, products: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/products/listini-matrix - Matrice prezzi per ruolo (OTTIMIZZATA)
// ============================================================
router.get('/listini-matrix', authenticate, isAdmin, async (req, res) => {
  try {
    const rolesRes = await pool.query(
      'SELECT id, name FROM client_roles WHERE is_active = TRUE ORDER BY sort_order, name'
    );
    const roles = rolesRes.rows;

    const productsRes = await pool.query(`
      SELECT id, code, name, base_price, vat_rate, category, is_published, supplier_id, category_id
      FROM products
      WHERE is_active = TRUE AND deleted_at IS NULL
      ORDER BY name
    `);

    const pricesRes = await pool.query(`
      SELECT product_id, role_id, price, discount_percent, markup_percent,
             price_includes_vat, discount_1, discount_2
      FROM prices_by_role
      WHERE is_active = TRUE
    `);

    const pricesMap = {};
    pricesRes.rows.forEach(p => {
      if (!pricesMap[p.product_id]) pricesMap[p.product_id] = {};
      pricesMap[p.product_id][p.role_id] = {
        price: p.price,
        discount_percent: p.discount_percent,
        markup_percent: p.markup_percent,
        price_includes_vat: p.price_includes_vat,
        discount_1: p.discount_1,
        discount_2: p.discount_2,
      };
    });

    const products = productsRes.rows.map(p => ({
      ...p,
      prices: pricesMap[p.id] || {}
    }));

    res.json({ success: true, roles, products });
  } catch (error) {
    console.error('[GET /products/listini-matrix]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// PUT /api/products/listini-matrix - Salva prezzi fissi in blocco
// ============================================================
router.put('/listini-matrix', authenticate, isAdmin, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { updates } = req.body;

    if (!Array.isArray(updates) || updates.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Nessun aggiornamento fornito' });
    }

    for (const u of updates) {
      await client.query(`
        INSERT INTO prices_by_role (product_id, role_id, role, price, markup_percent)
        SELECT $1::int, $2::int, cr.name, $3::numeric, $4::numeric
        FROM client_roles cr
        WHERE cr.id = $2::int
        ON CONFLICT (product_id, role_id) DO UPDATE SET
          price = EXCLUDED.price,
          markup_percent = EXCLUDED.markup_percent,
          role = EXCLUDED.role,
          updated_at = NOW()
      `, [u.product_id, u.role_id, u.price || 0, u.markup_percent || 0]);
    }

    await client.query('COMMIT');
    res.json({ success: true, message: `Aggiornati ${updates.length} prezzi` });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('[PUT /products/listini-matrix]', error.message);
    res.status(500).json({ success: false, error: error.message });
  } finally {
    client.release();
  }
});

// ============================================================
// POST /api/products/listini-matrix/copy - Copia prezzi da un ruolo a un altro
// ============================================================
router.post('/listini-matrix/copy', authenticate, isAdmin, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { from_role_id, to_role_id, overwrite = false } = req.body;

    if (!from_role_id || !to_role_id) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'from_role_id e to_role_id obbligatori' });
    }
    if (parseInt(from_role_id, 10) === parseInt(to_role_id, 10)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'I due ruoli devono essere diversi' });
    }

    const roleRes = await client.query('SELECT name FROM client_roles WHERE id = $1', [to_role_id]);
    if (roleRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Ruolo destinazione non trovato' });
    }
    const toRoleName = roleRes.rows[0].name;

    const result = await client.query(`
      INSERT INTO prices_by_role (product_id, role_id, role, price, discount_percent,
                                  markup_percent, price_includes_vat, discount_1, discount_2)
      SELECT product_id, $2::int, $3::text, price, discount_percent,
             markup_percent, price_includes_vat, discount_1, discount_2
      FROM prices_by_role
      WHERE role_id = $1::int AND is_active = TRUE
      ON CONFLICT (product_id, role_id) DO UPDATE SET
        price = EXCLUDED.price,
        discount_percent = EXCLUDED.discount_percent,
        markup_percent = EXCLUDED.markup_percent,
        price_includes_vat = EXCLUDED.price_includes_vat,
        discount_1 = EXCLUDED.discount_1,
        discount_2 = EXCLUDED.discount_2,
        role = EXCLUDED.role,
        updated_at = NOW()
      ${overwrite ? '' : 'WHERE prices_by_role.price IS NULL'}
    `, [from_role_id, to_role_id, toRoleName]);

    await client.query('COMMIT');
    res.json({
      success: true,
      message: `Copiati ${result.rowCount} prezzi verso il ruolo "${toRoleName}"`,
      count: result.rowCount
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('[POST /products/listini-matrix/copy]', error.message);
    res.status(500).json({ success: false, error: error.message });
  } finally {
    client.release();
  }
});
// ============================================================
// GET /api/products/featured/list - Lista articoli in vetrina (admin)
// ============================================================
router.get('/featured/list', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT p.*, c.name as category_name, s.name as supplier_name,
             COALESCE(i.quantity, 0) as stock
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN suppliers s ON s.id = p.supplier_id
      LEFT JOIN inventory i ON i.product_id = p.id
      WHERE p.deleted_at IS NULL AND p.is_featured = TRUE
      ORDER BY p.featured_order NULLS LAST, p.id
      LIMIT 9
    `);
    res.json({ success: true, featured: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/products/featured/reorder - Riordina vetrina
// ============================================================
router.post('/featured/reorder', authenticate, isAdmin, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { order } = req.body;
    if (!Array.isArray(order)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Array ordine richiesto' });
    }
    for (let i = 0; i < order.length; i++) {
      await client.query(
        'UPDATE products SET featured_order = $1 WHERE id = $2 AND is_featured = TRUE',
        [i, order[i]]
      );
    }
    await client.query('COMMIT');
    res.json({ success: true, message: 'Ordine vetrina aggiornato' });
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(500).json({ success: false, error: error.message });
  } finally {
    client.release();
  }
});

// ============================================================
// PUT /api/products/:id/featured - Aggiungi/rimuovi dalla vetrina
// ============================================================
router.put('/:id/featured', authenticate, isAdmin, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { id } = req.params;
    const { featured } = req.body;

    if (featured) {
      const count = await client.query(
        'SELECT COUNT(*) FROM products WHERE is_featured = TRUE AND deleted_at IS NULL'
      );
      if (parseInt(count.rows[0].count, 10) >= 9) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'Massimo 9 articoli in vetrina' });
      }
      const maxOrder = await client.query(
        'SELECT COALESCE(MAX(featured_order), -1) + 1 AS next FROM products WHERE is_featured = TRUE'
      );
      await client.query(
        'UPDATE products SET is_featured = TRUE, featured_order = $1 WHERE id = $2',
        [maxOrder.rows[0].next, id]
      );
    } else {
      await client.query(
        'UPDATE products SET is_featured = FALSE, featured_order = NULL WHERE id = $1',
        [id]
      );
    }

    await client.query('COMMIT');
    res.json({ success: true, message: featured ? 'Aggiunto alla vetrina' : 'Rimosso dalla vetrina' });
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(500).json({ success: false, error: error.message });
  } finally {
    client.release();
  }
});

// ============================================================
// GET /api/products/:id - Dettaglio prodotto
// ============================================================
router.get('/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(`
      SELECT p.*, c.name as category_name, s.name as supplier_name,
             COALESCE(i.quantity, 0) as stock
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN suppliers s ON s.id = p.supplier_id
      LEFT JOIN inventory i ON i.product_id = p.id
      WHERE p.id = $1 AND p.deleted_at IS NULL
    `, [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Prodotto non trovato' });
    }
    res.json({ success: true, product: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/products - Crea prodotto
// ============================================================
router.post('/', authenticate, isAdmin, async (req, res) => {
  try {
    const {
      code, barcode, name, description, category_id, supplier_id, supplier_code,
      brand, model, image_url, supplier_price, base_price, vat_rate, unit,
      is_published, margin_percent, supplier_list_price, supplier_discount,
      supplier_transport, supplier_fees
    } = req.body;

    let finalCode = toNull(code);
    if (!finalCode) {
      const year = new Date().getFullYear();
      const countRes = await pool.query('SELECT COUNT(*) FROM products');
      const nextNum = parseInt(countRes.rows[0].count) + 1;
      finalCode = `OCR-${year}-${String(nextNum).padStart(4, '0')}`;
    }

    const result = await pool.query(`
      INSERT INTO products (
        code, barcode, name, description, category_id, supplier_id, supplier_code,
        brand, model, image_url, supplier_price, base_price, vat_rate, unit,
        is_published, margin_percent, supplier_list_price, supplier_discount,
        supplier_transport, supplier_fees, created_by
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
        $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21
      )
      RETURNING *
    `, [
      finalCode, toNull(barcode), name, toNull(description), toInt(category_id), toInt(supplier_id), toNull(supplier_code),
      toNull(brand), toNull(model), toNull(image_url), toFloat(supplier_price), toFloat(base_price), toFloat(vat_rate) || 22, unit || 'pz',
      is_published !== false, toFloat(margin_percent) || 15, toFloat(supplier_list_price), toFloat(supplier_discount),
      toFloat(supplier_transport), toFloat(supplier_fees), req.user.id
    ]);

    await pool.query(`
      INSERT INTO inventory (product_id, quantity, min_stock, max_stock)
      VALUES ($1, 0, 5, 100) ON CONFLICT (product_id) DO NOTHING
    `, [result.rows[0].id]);

    res.json({ success: true, message: 'Prodotto creato', product: result.rows[0] });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(400).json({ success: false, message: 'Codice già esistente' });
    }
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// PUT /api/products/:id - Modifica prodotto
// ============================================================
router.put('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const {
      code, barcode, name, description, category_id, supplier_id, supplier_code,
      brand, model, image_url, supplier_price, base_price, vat_rate, unit,
      is_published, margin_percent, supplier_list_price, supplier_discount,
      supplier_transport, supplier_fees
    } = req.body;

    const result = await pool.query(`
      UPDATE products SET
        code = COALESCE($1, code),
        barcode = COALESCE($2, barcode),
        name = COALESCE($3, name),
        description = COALESCE($4, description),
        category_id = $5,
        supplier_id = $6,
        supplier_code = COALESCE($7, supplier_code),
        brand = COALESCE($8, brand),
        model = COALESCE($9, model),
        image_url = COALESCE($10, image_url),
        supplier_price = $11,
        base_price = $12,
        vat_rate = COALESCE($13, vat_rate),
        unit = COALESCE($14, unit),
        is_published = COALESCE($15, is_published),
        margin_percent = COALESCE($16, margin_percent),
        supplier_list_price = $17,
        supplier_discount = $18,
        supplier_transport = $19,
        supplier_fees = $20,
        updated_at = NOW(),
        updated_by = $21
      WHERE id = $22 AND deleted_at IS NULL
      RETURNING *
    `, [
      toNull(code), toNull(barcode), toNull(name), toNull(description),
      toInt(category_id), toInt(supplier_id), toNull(supplier_code),
      toNull(brand), toNull(model), toNull(image_url),
      toFloat(supplier_price), toFloat(base_price), toFloat(vat_rate), toNull(unit),
      is_published, toFloat(margin_percent),
      toFloat(supplier_list_price), toFloat(supplier_discount),
      toFloat(supplier_transport), toFloat(supplier_fees),
      req.user.id, id
    ]);

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Prodotto non trovato' });
    }
    res.json({ success: true, message: 'Prodotto aggiornato', product: result.rows[0] });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(400).json({ success: false, message: 'Codice già esistente' });
    }
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// PUT /api/products/:id/publish - Toggle pubblicazione
// ============================================================
router.put('/:id/publish', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { is_published } = req.body;

    const result = await pool.query(`
      UPDATE products SET
        is_published = $1,
        published_at = CASE WHEN $1 THEN NOW() ELSE NULL END,
        published_by = CASE WHEN $1 THEN $2::int ELSE NULL END,
        updated_at = NOW()
      WHERE id = $3 AND deleted_at IS NULL
      RETURNING id, is_published
    `, [is_published, req.user.id, id]);

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Prodotto non trovato' });
    }
    res.json({ success: true, product: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// DELETE /api/products/:id - Soft delete
// ============================================================
router.delete('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(`
      UPDATE products SET deleted_at = NOW()
      WHERE id = $1 AND deleted_at IS NULL
      RETURNING id
    `, [id]);

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Prodotto non trovato' });
    }
    res.json({ success: true, message: 'Prodotto spostato nel cestino' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/products/upload-temp-image
// ============================================================
router.post('/upload-temp-image', authenticate, isAdmin, upload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ success: false, error: 'Nessun file caricato' });
  const imageUrl = `/uploads/products/${req.file.filename}`;
  res.json({ success: true, image_url: imageUrl });
});

// ============================================================
// GET /api/products/:id/role-prices - Listino per ruolo
// ============================================================
router.get('/:id/role-prices', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(`
      SELECT * FROM prices_by_role WHERE product_id = $1 AND is_active = TRUE
    `, [id]);
    res.json({ success: true, role_prices: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/products/:id/role-prices - Salva listino per ruolo
// ============================================================
router.post('/:id/role-prices', authenticate, isAdmin, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { id } = req.params;
    const { prices } = req.body;

    if (!Array.isArray(prices) || prices.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Nessun prezzo fornito' });
    }

    for (const p of prices) {
      await client.query(`
        INSERT INTO prices_by_role (
          product_id, role_id, role, price, discount_percent, markup_percent,
          price_includes_vat, discount_1, discount_2
        )
        SELECT $1::int, $2::int, cr.name, $3::numeric, $4::numeric, $5::numeric,
               $6::boolean, $7::numeric, $8::numeric
        FROM client_roles cr
        WHERE cr.id = $2::int
        ON CONFLICT (product_id, role_id) DO UPDATE SET
          price = EXCLUDED.price,
          discount_percent = EXCLUDED.discount_percent,
          markup_percent = EXCLUDED.markup_percent,
          price_includes_vat = EXCLUDED.price_includes_vat,
          discount_1 = EXCLUDED.discount_1,
          discount_2 = EXCLUDED.discount_2,
          role = EXCLUDED.role,
          updated_at = NOW()
      `, [
        id, p.role_id,
        p.price || 0,
        p.discount_percent || 0,
        p.markup_percent || 0,
        p.price_includes_vat || false,
        p.discount_1 || 0,
        p.discount_2 || 0
      ]);
    }

    await client.query('COMMIT');
    res.json({ success: true, message: 'Listino salvato' });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('[POST /products/:id/role-prices]', error.message);
    res.status(500).json({ success: false, error: error.message });
  } finally {
    client.release();
  }
});

// ============================================================
// DELETE /api/products/:id/role-prices/:roleId - Elimina prezzo per ruolo
// ============================================================
router.delete('/:id/role-prices/:roleId', authenticate, isAdmin, async (req, res) => {
  try {
    const { id, roleId } = req.params;
    const result = await pool.query(`
      DELETE FROM prices_by_role
      WHERE product_id = $1 AND role_id = $2
      RETURNING product_id, role_id
    `, [id, roleId]);

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Prezzo non trovato' });
    }
    res.json({ success: true, message: 'Prezzo rimosso' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/products/bulk-role-prices
// ============================================================
router.post('/bulk-role-prices', authenticate, isAdmin, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { role_id, markup_percent, price_includes_vat, discount_1, discount_2, category_filter } = req.body;

    if (!role_id) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'role_id obbligatorio' });
    }

    let productQuery = 'SELECT id, base_price FROM products WHERE is_active = TRUE AND deleted_at IS NULL';
    const params = [];

    if (category_filter) {
      params.push(category_filter);
      productQuery += ` AND LOWER(category) = LOWER($${params.length})`;
    }

    const products = await client.query(productQuery, params);

    const markup = parseFloat(markup_percent) || 0;
    const vatMultiplier = price_includes_vat ? 1.22 : 1;
    const d1 = parseFloat(discount_1) || 0;
    const d2 = parseFloat(discount_2) || 0;

    let aggiornati = 0;

    const roleRes = await client.query('SELECT name FROM client_roles WHERE id = $1', [role_id]);
    const roleName = roleRes.rows.length > 0 ? roleRes.rows[0].name : 'custom';

    for (const p of products.rows) {
      const basePrice = parseFloat(p.base_price) || 0;
      const calculatedPrice = Math.round(basePrice * (1 + markup / 100) * vatMultiplier * 100) / 100;

      await client.query(`
        INSERT INTO prices_by_role (
          product_id, role_id, role, price, markup_percent, price_includes_vat, discount_1, discount_2
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        ON CONFLICT (product_id, role_id) DO UPDATE SET
          price = EXCLUDED.price,
          markup_percent = EXCLUDED.markup_percent,
          price_includes_vat = EXCLUDED.price_includes_vat,
          discount_1 = EXCLUDED.discount_1,
          discount_2 = EXCLUDED.discount_2,
          role = EXCLUDED.role,
          updated_at = NOW()
      `, [
        p.id, role_id, roleName,
        calculatedPrice, markup, price_includes_vat || false, d1, d2
      ]);

      aggiornati++;
    }

    await client.query('COMMIT');
    res.json({
      success: true,
      message: `Aggiornati ${aggiornati} prezzi per il ruolo "${roleName}"`,
      count: aggiornati
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('[POST /products/bulk-role-prices]', error.message);
    res.status(500).json({ success: false, error: error.message });
  } finally {
    client.release();
  }
});

// ============================================================
// GET /api/products/:id/suppliers - Lista fornitori dell'articolo
// ============================================================
router.get('/:id/suppliers', authenticate, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT ps.*, s.name as supplier_name
      FROM product_suppliers ps
      JOIN suppliers s ON s.id = ps.supplier_id
      WHERE ps.product_id = $1
    `, [req.params.id]);
    res.json({ success: true, suppliers: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/products/:id/suppliers - Aggiungi fornitore all'articolo
// ============================================================
router.post('/:id/suppliers', authenticate, isAdmin, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { id } = req.params;
    const { supplier_id, supplier_code, supplier_price, supplier_price_gross, lead_time_days, min_order_qty, is_default, notes } = req.body;

    if (is_default) {
      await client.query('UPDATE product_suppliers SET is_default = FALSE WHERE product_id = $1', [id]);
    }

    const result = await client.query(`
      INSERT INTO product_suppliers (
        product_id, supplier_id, supplier_code, supplier_price, supplier_price_gross, 
        lead_time_days, min_order_qty, is_default, notes
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      ON CONFLICT (product_id, supplier_id) DO UPDATE SET
        supplier_code = EXCLUDED.supplier_code,
        supplier_price = EXCLUDED.supplier_price,
        supplier_price_gross = EXCLUDED.supplier_price_gross,
        lead_time_days = EXCLUDED.lead_time_days,
        min_order_qty = EXCLUDED.min_order_qty,
        is_default = EXCLUDED.is_default,
        notes = EXCLUDED.notes
      RETURNING *
    `, [
      id, supplier_id, supplier_code || null, 
      parseFloat(supplier_price) || null, parseFloat(supplier_price_gross) || null,
      parseInt(lead_time_days) || null, parseInt(min_order_qty) || 1, is_default || false, notes || null
    ]);

    await updateProductPriceFromSuppliers(client, id);

    await client.query('COMMIT');
    res.json({ success: true, supplier: result.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(500).json({ success: false, error: error.message });
  } finally {
    client.release();
  }
});

// ============================================================
// PUT /api/products/:id/suppliers/:supplierId - Modifica fornitore
// ============================================================
router.put('/:id/suppliers/:supplierId', authenticate, isAdmin, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { id, supplierId } = req.params;
    const { supplier_id, supplier_code, supplier_price, supplier_price_gross, lead_time_days, min_order_qty, is_default, notes } = req.body;

    if (is_default) {
      await client.query('UPDATE product_suppliers SET is_default = FALSE WHERE product_id = $1 AND id != $2', [id, supplierId]);
    }

    const result = await client.query(`
      UPDATE product_suppliers SET
        supplier_id = $1,
        supplier_code = $2,
        supplier_price = $3,
        supplier_price_gross = $4,
        lead_time_days = $5,
        min_order_qty = $6,
        is_default = $7,
        notes = $8
      WHERE id = $9 AND product_id = $10
      RETURNING *
    `, [
      supplier_id, supplier_code || null, 
      parseFloat(supplier_price) || null, parseFloat(supplier_price_gross) || null,
      parseInt(lead_time_days) || null, parseInt(min_order_qty) || 1, is_default || false, notes || null,
      supplierId, id
    ]);

    await updateProductPriceFromSuppliers(client, id);

    await client.query('COMMIT');

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Fornitore non trovato' });
    }
    res.json({ success: true, supplier: result.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(500).json({ success: false, error: error.message });
  } finally {
    client.release();
  }
});

// ============================================================
// DELETE /api/products/:id/suppliers/:supplierId - Rimuovi fornitore
// ============================================================
router.delete('/:id/suppliers/:supplierId', authenticate, isAdmin, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { id, supplierId } = req.params;
    const result = await client.query('DELETE FROM product_suppliers WHERE id = $1 AND product_id = $2 RETURNING id', [supplierId, id]);
    
    await updateProductPriceFromSuppliers(client, id);

    await client.query('COMMIT');

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Fornitore non trovato' });
    }
    res.json({ success: true, message: 'Fornitore rimosso' });
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(500).json({ success: false, error: error.message });
  } finally {
    client.release();
  }
});

module.exports = router;