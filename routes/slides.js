// routes/slides.js
const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

// ============================================================
// MULTER — Upload slide
// ============================================================
const SLIDE_DIR = 'C:/uploads/slides';

if (!fs.existsSync(SLIDE_DIR)) {
  fs.mkdirSync(SLIDE_DIR, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    if (!fs.existsSync(SLIDE_DIR)) fs.mkdirSync(SLIDE_DIR, { recursive: true });
    cb(null, SLIDE_DIR);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `slide-${Date.now()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 2 * 1024 * 1024 }, // 2 MB
  fileFilter: (req, file, cb) => {
    const allowed = ['.png', '.jpg', '.jpeg', '.webp'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (!allowed.includes(ext)) {
      return cb(new Error('Formato non supportato. Usa PNG, JPG o WEBP.'));
    }
    cb(null, true);
  },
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
// POST /api/slides - Crea slide (con upload)
// ============================================================
router.post('/', authenticate, isAdmin, upload.single('image'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Immagine obbligatoria' });
    }

    const imageUrl = `/uploads/slides/${req.file.filename}`;
    const { title, link_url } = req.body;

    // Ordine: ultimo + 1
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
// Body: { order: [id1, id2, id3, ...] }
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