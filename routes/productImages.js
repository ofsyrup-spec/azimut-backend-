// routes/productImages.js
const express = require('express');
const router = express.Router();
const multer = require('multer');
const cloudinary = require('cloudinary').v2;
const { CloudinaryStorage } = require('multer-storage-cloudinary');
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const storage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: {
    folder: 'azimut/products',
    allowed_formats: ['jpg', 'jpeg', 'png', 'webp', 'gif'],
    transformation: [{ width: 1000, height: 1000, crop: 'limit' }],
  },
});

const upload = multer({ storage });

router.get('/product/:productId', authenticate, async (req, res) => {
  try {
    const productId = parseInt(req.params.productId, 10);
    if (isNaN(productId)) return res.status(400).json({ success: false, error: 'productId non valido' });
    const result = await pool.query(`SELECT id, product_id, url, alt_text, position, is_primary, created_at FROM product_images WHERE product_id = $1::int ORDER BY is_primary DESC, position ASC, id ASC`, [productId]);
    res.json({ success: true, images: result.rows });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

router.post('/upload/:productId', authenticate, isAdmin, upload.array('images', 20), async (req, res) => {
  try {
    const productId = parseInt(req.params.productId, 10);
    if (isNaN(productId)) return res.status(400).json({ success: false, error: 'productId non valido' });
    const prod = await pool.query('SELECT id FROM products WHERE id = $1::int', [productId]);
    if (prod.rows.length === 0) return res.status(404).json({ success: false, error: 'Articolo non trovato' });
    if (!req.files || req.files.length === 0) return res.status(400).json({ success: false, error: 'Nessun file caricato' });

    const maxPos = await pool.query('SELECT COALESCE(MAX(position), -1) + 1 AS next FROM product_images WHERE product_id = $1::int', [productId]);
    let nextPos = maxPos.rows[0].next;
    const primaryCheck = await pool.query('SELECT id FROM product_images WHERE product_id = $1::int AND is_primary = TRUE', [productId]);
    let hasPrimary = primaryCheck.rows.length > 0;
    const inserted = [];

    for (const file of req.files) {
      const url = file.path;
      const isPrimary = !hasPrimary;
      const r = await pool.query(`INSERT INTO product_images (product_id, url, alt_text, position, is_primary) VALUES ($1::int, $2::text, $3::text, $4::int, $5::boolean) RETURNING id, url, alt_text, position, is_primary`, [productId, url, file.originalname, nextPos, isPrimary]);
      if (isPrimary) await pool.query('UPDATE products SET image_url = $1::text WHERE id = $2::int', [url, productId]);
      inserted.push(r.rows[0]);
      nextPos++;
      if (isPrimary) hasPrimary = true;
    }
    res.json({ success: true, message: `${inserted.length} foto caricate`, images: inserted });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

router.delete('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ success: false, error: 'id non valido' });
    const result = await pool.query('SELECT product_id, url, is_primary FROM product_images WHERE id = $1::int', [id]);
    if (result.rows.length === 0) return res.status(404).json({ success: false, error: 'Foto non trovata' });
    const { product_id, url, is_primary } = result.rows[0];
    
    if (url && url.includes('cloudinary')) {
      try {
        const parts = url.split('/');
        const filename = parts.pop().split('.')[0];
        await cloudinary.uploader.destroy(`azimut/products/${filename}`);
      } catch (e) { console.error('Errore eliminazione Cloudinary:', e.message); }
    }
    await pool.query('DELETE FROM product_images WHERE id = $1::int', [id]);
    if (is_primary) {
      const next = await pool.query('SELECT id, url FROM product_images WHERE product_id = $1::int ORDER BY position ASC, id ASC LIMIT 1', [product_id]);
      if (next.rows.length > 0) {
        await pool.query('UPDATE product_images SET is_primary = TRUE WHERE id = $1::int', [next.rows[0].id]);
        await pool.query('UPDATE products SET image_url = $1::text WHERE id = $2::int', [next.rows[0].url, product_id]);
      } else {
        await pool.query('UPDATE products SET image_url = NULL WHERE id = $1::int', [product_id]);
      }
    }
    res.json({ success: true, message: 'Foto eliminata' });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

router.post('/:id/primary', authenticate, isAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ success: false, error: 'id non valido' });
    const r = await pool.query('SELECT product_id, url FROM product_images WHERE id = $1::int', [id]);
    if (r.rows.length === 0) return res.status(404).json({ success: false, error: 'Foto non trovata' });
    const { product_id, url } = r.rows[0];
    await pool.query('UPDATE product_images SET is_primary = FALSE WHERE product_id = $1::int', [product_id]);
    await pool.query('UPDATE product_images SET is_primary = TRUE WHERE id = $1::int', [id]);
    await pool.query('UPDATE products SET image_url = $1::text WHERE id = $2::int', [url, product_id]);
    res.json({ success: true, message: 'Foto principale aggiornata' });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

router.post('/reorder', authenticate, isAdmin, async (req, res) => {
  try {
    const { order } = req.body;
    if (!Array.isArray(order)) return res.status(400).json({ success: false, error: 'order deve essere un array' });
    for (let i = 0; i < order.length; i++) await pool.query('UPDATE product_images SET position = $1::int WHERE id = $2::int', [i, parseInt(order[i], 10)]);
    res.json({ success: true, message: 'Ordine aggiornato' });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

module.exports = router;