// routes/settings.js
const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

// ============================================================
// MULTER — Upload logo
// ============================================================
const LOGO_DIR = 'C:/uploads/logos';

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    if (!fs.existsSync(LOGO_DIR)) {
      fs.mkdirSync(LOGO_DIR, { recursive: true });
    }
    cb(null, LOGO_DIR);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `company-logo${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['.png', '.jpg', '.jpeg', '.svg', '.webp'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (!allowed.includes(ext)) {
      return cb(new Error('Formato non supportato. Usa PNG, JPG, SVG o WEBP.'));
    }
    cb(null, true);
  },
});

// ============================================================
// ROTTE PUBBLICHE (senza auth)
// ============================================================

// GET /api/settings/public/company-logo
router.get('/public/company-logo', async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT value FROM settings WHERE key = 'company_logo_url'"
    );
    if (result.rows.length === 0 || !result.rows[0].value) {
      return res.json({ success: true, logo_url: null });
    }
    res.json({ success: true, logo_url: result.rows[0].value });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// ROTTE ADMIN
// ============================================================

// GET /api/settings
router.get('/', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query('SELECT key, value, description FROM settings ORDER BY key');
    const settings = {};
    result.rows.forEach((r) => {
      settings[r.key] = r.value;
    });
    res.json({ success: true, settings });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/settings/:key
router.get('/:key', async (req, res) => {
  try {
    const { key } = req.params;
    const result = await pool.query('SELECT key, value FROM settings WHERE key = $1', [key]);
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Impostazione non trovata' });
    }
    res.json({ success: true, key: result.rows[0].key, value: result.rows[0].value });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// PUT /api/settings
router.put('/', authenticate, isAdmin, async (req, res) => {
  try {
    const settings = req.body;

    for (const [key, value] of Object.entries(settings)) {
      await pool.query(`
        INSERT INTO settings (key, value, updated_at)
        VALUES ($1, $2, NOW())
        ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW()
      `, [key, String(value)]);
    }

    res.json({ success: true, message: 'Impostazioni salvate' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/settings/upload-logo
router.post(
  '/upload-logo',
  authenticate,
  isAdmin,
  upload.single('logo'),
  async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ success: false, message: 'Nessun file caricato' });
      }

      const filename = req.file.filename;
      const logoUrl = `/uploads/logos/${filename}`;

      await pool.query(`
        INSERT INTO settings (key, value, description, updated_at, updated_by)
        VALUES ('company_logo_url', $1, 'URL logo azienda', NOW(), $2)
        ON CONFLICT (key) DO UPDATE SET
          value = $1,
          updated_at = NOW(),
          updated_by = $2
      `, [logoUrl, req.user.id]);

      res.json({
        success: true,
        message: 'Logo caricato',
        logo_url: logoUrl,
      });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  }
);

// DELETE /api/settings/remove-logo
router.delete('/remove-logo', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT value FROM settings WHERE key = 'company_logo_url'"
    );

    if (result.rows.length > 0 && result.rows[0].value) {
      const oldPath = result.rows[0].value.replace('/uploads/', 'C:/uploads/');
      try {
        if (fs.existsSync(oldPath)) {
          fs.unlinkSync(oldPath);
        }
      } catch (e) {
        console.warn('Impossibile eliminare file logo:', e.message);
      }
    }

    await pool.query(`
      INSERT INTO settings (key, value, description, updated_at)
      VALUES ('company_logo_url', '', 'URL logo azienda', NOW())
      ON CONFLICT (key) DO UPDATE SET value = '', updated_at = NOW()
    `);

    res.json({ success: true, message: 'Logo rimosso' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;