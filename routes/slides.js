// routes/slides.js
const express = require('express');
const router = express.Router();
const multer = require('multer');
const cloudinary = require('cloudinary').v2;
const { CloudinaryStorage } = require('multer-storage-cloudinary');
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

// ============================================================
// CLOUDINARY CONFIG
// ============================================================
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// ============================================================
// MULTER — Upload slide su Cloudinary
// ============================================================
const storage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: {
    folder: 'azimut/slides',
    allowed_formats: ['png', 'jpg', 'jpeg', 'webp'],
    transformation: [{ width: 1600, height: 600, crop: 'limit' }],
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 2 * 1024 * 1024 }, // 2 MB
});

const toNull = (v) => {
  if (v === undefined || v === null) return null;
  if (typeof v === 'string' && v.trim() === '') return null;
  return v;
};

// ============================================================
// GET /api/slides - Lista slide (admin)
// ============================================================
router.get('/', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT * FROM homepage_slides
      WHERE deleted_at IS NULL
      ORDER BY slide_order, id
    `);
    res.json({ success: true, slides: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/slides - Crea slide (con upload su Cloudinary)
// ============================================================
router.post('/', authenticate, isAdmin, upload.single('image'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Immagine obbligatoria' });
    }

    // Cloudinary restituisce l'URL completo in req.file.path
    const imageUrl = req.file.path;
    const { title, link_url } = req.body;

    const maxOrder = await pool.query(
      'SELECT COALESCE(MAX(slide_order), -1) + 1 AS next_order FROM homepage_slides WHERE deleted_at IS NULL'
    );
    const nextOrder = maxOrder.rows[0].next_order;

    const result = await pool.query(`
      INSERT INTO homepage_slides (title, image_url, link_url, slide_order, is_active, created_by)
      VALUES ($1, $2, $3, $4, TRUE, $5)
      RETURNING *
    `, [toNull(title), imageUrl, toNull(link_url), nextOrder, req.user.id]);

    res.json({ success: true, message: 'Slide creata', slide: result.rows[0] });
  } catch (error) {
    console.error('[POST /slides]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// PUT /api/slides/:id - Modifica slide
// ============================================================
router.put('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { title, link_url, is_active } = req.body;

    const result = await pool.query(`
      UPDATE homepage_slides SET
        title = $1,
        link_url = $2,
        is_active = COALESCE($3, is_active),
        updated_at = NOW()
      WHERE id = $4 AND deleted_at IS NULL
      RETURNING *
    `, [toNull(title), toNull(link_url), is_active, id]);

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Slide non trovata' });
    }

    res.json({ success: true, message: 'Slide aggiornata', slide: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/slides/reorder - Riordina slide
// ============================================================
router.post('/reorder', authenticate, isAdmin, async (req, res) => {
  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');
    const { order } = req.body;

    if (!Array.isArray(order)) {
      await dbClient.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Array ordine richiesto' });
    }

    for (let i = 0; i < order.length; i++) {
      await dbClient.query(
        'UPDATE homepage_slides SET slide_order = $1 WHERE id = $2',
        [i, order[i]]
      );
    }

    await dbClient.query('COMMIT');
    res.json({ success: true, message: 'Ordine aggiornato' });
  } catch (error) {
    await dbClient.query('ROLLBACK');
    res.status(500).json({ success: false, error: error.message });
  } finally {
    dbClient.release();
  }
});

// ============================================================
// POST /api/slides/:id/toggle - Attiva/disattiva
// ============================================================
router.post('/:id/toggle', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(`
      UPDATE homepage_slides SET
        is_active = NOT is_active,
        updated_at = NOW()
      WHERE id = $1 AND deleted_at IS NULL
      RETURNING id, is_active
    `, [id]);

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Slide non trovata' });
    }

    res.json({ success: true, is_active: result.rows[0].is_active });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// DELETE /api/slides/:id - Soft delete
// ============================================================
router.delete('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const result = await pool.query(`
      UPDATE homepage_slides SET deleted_at = NOW()
      WHERE id = $1 AND deleted_at IS NULL
      RETURNING id
    `, [id]);

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Slide non trovata' });
    }

    res.json({ success: true, message: 'Slide eliminata' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;