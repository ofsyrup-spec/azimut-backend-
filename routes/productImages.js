// routes/productImages.js
// Gestione foto multiple per articoli
const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

// ============================================================
// CONFIGURAZIONE UPLOAD
// ============================================================
const UPLOADS_DIR = 'C:/uploads/products';

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const productId = req.params.productId || req.body.productId || 'temp';
    const dir = path.join(UPLOADS_DIR, String(productId));
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const uniqueName = `${Date.now()}-${Math.random().toString(36).substring(7)}${ext}`;
    cb(null, uniqueName);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB max
  fileFilter: (req, file, cb) => {
    const allowed = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Formato non supportato. Usa JPG, PNG, WEBP o GIF'));
    }
  },
});

// ============================================================
// GET /api/product-images/product/:productId
// Lista foto di un articolo
// ============================================================
router.get('/product/:productId', authenticate, async (req, res) => {
  try {
    const productId = parseInt(req.params.productId, 10);
    if (isNaN(productId)) {
      return res.status(400).json({ success: false, error: 'productId non valido' });
    }

    const result = await pool.query(`
      SELECT id, product_id, url, alt_text, position, is_primary, created_at
      FROM product_images
      WHERE product_id = $1::int
      ORDER BY is_primary DESC, position ASC, id ASC
    `, [productId]);

    res.json({ success: true, images: result.rows });
  } catch (error) {
    console.error('[GET /product-images/product/:productId]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/product-images/upload/:productId
// Carica una o più foto per un articolo
// ============================================================
router.post(
  '/upload/:productId',
  authenticate,
  isAdmin,
  upload.array('images', 20),
  async (req, res) => {
    try {
      const productId = parseInt(req.params.productId, 10);
      if (isNaN(productId)) {
        return res.status(400).json({ success: false, error: 'productId non valido' });
      }

      const prod = await pool.query(
        'SELECT id FROM products WHERE id = $1::int',
        [productId]
      );
      if (prod.rows.length === 0) {
        return res.status(404).json({ success: false, error: 'Articolo non trovato' });
      }

      if (!req.files || req.files.length === 0) {
        return res.status(400).json({ success: false, error: 'Nessun file caricato' });
      }

      const maxPos = await pool.query(
        'SELECT COALESCE(MAX(position), -1) + 1 AS next FROM product_images WHERE product_id = $1::int',
        [productId]
      );
      let nextPos = maxPos.rows[0].next;

      const primaryCheck = await pool.query(
        'SELECT id FROM product_images WHERE product_id = $1::int AND is_primary = TRUE',
        [productId]
      );
      let hasPrimary = primaryCheck.rows.length > 0;

      const inserted = [];

      for (const file of req.files) {
        const url = `/uploads/products/${productId}/${file.filename}`;
        const isPrimary = !hasPrimary;

        const r = await pool.query(`
          INSERT INTO product_images
            (product_id, url, alt_text, position, is_primary)
          VALUES ($1::int, $2::text, $3::text, $4::int, $5::boolean)
          RETURNING id, url, alt_text, position, is_primary
        `, [productId, url, file.originalname, nextPos, isPrimary]);

        // ✅ SEMPRE: aggiorna products.image_url con la principale
        if (isPrimary) {
          await pool.query(
            'UPDATE products SET image_url = $1::text WHERE id = $2::int',
            [url, productId]
          );
        }

        inserted.push(r.rows[0]);
        nextPos++;
        if (isPrimary) hasPrimary = true;
      }

      res.json({
        success: true,
        message: `${inserted.length} foto caricate`,
        images: inserted,
      });
    } catch (error) {
      console.error('[POST /product-images/upload/:productId]', error.message);
      res.status(500).json({ success: false, error: error.message });
    }
  }
);

// ============================================================
// DELETE /api/product-images/:id
// Elimina una foto
// ============================================================
router.delete('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ success: false, error: 'id non valido' });
    }

    const result = await pool.query(
      'SELECT product_id, url, is_primary FROM product_images WHERE id = $1::int',
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Foto non trovata' });
    }

    const { product_id, url, is_primary } = result.rows[0];

    // Elimina file dal disco
    if (url) {
      const filePath = path.join('C:/uploads', url.replace('/uploads/', ''));
      try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch (e) {
        console.error('Errore eliminazione file:', e.message);
      }
    }

    // Elimina dal DB
    await pool.query('DELETE FROM product_images WHERE id = $1::int', [id]);

    // Se era la principale, promuovi la prima disponibile
    if (is_primary) {
      const next = await pool.query(`
        SELECT id, url FROM product_images
        WHERE product_id = $1::int
        ORDER BY position ASC, id ASC LIMIT 1
      `, [product_id]);

      if (next.rows.length > 0) {
        await pool.query(
          'UPDATE product_images SET is_primary = TRUE WHERE id = $1::int',
          [next.rows[0].id]
        );
        await pool.query(
          'UPDATE products SET image_url = $1::text WHERE id = $2::int',
          [next.rows[0].url, product_id]
        );
      } else {
        // Nessuna foto rimasta → svuota image_url
        await pool.query(
          'UPDATE products SET image_url = NULL WHERE id = $1::int',
          [product_id]
        );
      }
    }

    res.json({ success: true, message: 'Foto eliminata' });
  } catch (error) {
    console.error('[DELETE /product-images/:id]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/product-images/:id/primary
// Imposta una foto come principale
// ============================================================
router.post('/:id/primary', authenticate, isAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      return res.status(400).json({ success: false, error: 'id non valido' });
    }

    const r = await pool.query(
      'SELECT product_id, url FROM product_images WHERE id = $1::int',
      [id]
    );
    if (r.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Foto non trovata' });
    }

    const { product_id, url } = r.rows[0];

    // Rimuovi primary da tutte le foto dell'articolo
    await pool.query(
      'UPDATE product_images SET is_primary = FALSE WHERE product_id = $1::int',
      [product_id]
    );

    // Imposta questa come principale
    await pool.query(
      'UPDATE product_images SET is_primary = TRUE WHERE id = $1::int',
      [id]
    );

    // Aggiorna anche il campo image_url su products
    await pool.query(
      'UPDATE products SET image_url = $1::text WHERE id = $2::int',
      [url, product_id]
    );

    res.json({ success: true, message: 'Foto principale aggiornata' });
  } catch (error) {
    console.error('[POST /product-images/:id/primary]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/product-images/reorder
// Riordina le foto di un articolo
// ============================================================
router.post('/reorder', authenticate, isAdmin, async (req, res) => {
  try {
    const { order } = req.body;
    if (!Array.isArray(order)) {
      return res.status(400).json({ success: false, error: 'order deve essere un array' });
    }

    for (let i = 0; i < order.length; i++) {
      await pool.query(
        'UPDATE product_images SET position = $1::int WHERE id = $2::int',
        [i, parseInt(order[i], 10)]
      );
    }

    res.json({ success: true, message: 'Ordine aggiornato' });
  } catch (error) {
    console.error('[POST /product-images/reorder]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;