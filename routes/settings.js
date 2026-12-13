// routes/settings.js
const express = require('express');
const router = express.Router();
const multer = require('multer');
const axios = require('axios');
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
    folder: 'azimut/logos',
    allowed_formats: ['png', 'jpg', 'jpeg', 'svg', 'webp'],
    transformation: [{ width: 500, height: 500, crop: 'limit' }],
  },
});

const upload = multer({ storage });

router.get('/public/company-logo', async (req, res) => {
  try {
    const result = await pool.query("SELECT value FROM settings WHERE key = 'company_logo_url'");
    res.json({ success: true, logo_url: result.rows[0]?.value || null });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

// ============================================================
// GET /api/settings/proxy-logo
// Proxy per il logo (aggira il blocco ORB del browser)
// ============================================================
router.get('/proxy-logo', async (req, res) => {
  try {
    const result = await pool.query("SELECT value FROM settings WHERE key = 'company_logo_url'");
    const logoUrl = result.rows[0]?.value;

    if (!logoUrl) {
      return res.status(404).send('Logo non trovato');
    }

    if (logoUrl.startsWith('http')) {
      const imageResponse = await axios.get(logoUrl, { responseType: 'arraybuffer' });
      res.setHeader('Content-Type', imageResponse.headers['content-type'] || 'image/jpeg');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.send(Buffer.from(imageResponse.data));
    } else {
      res.redirect(logoUrl);
    }
  } catch (error) {
    console.error('[GET /settings/proxy-logo]', error.message);
    res.status(500).send('Errore interno');
  }
});

router.get('/', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query('SELECT key, value, description FROM settings ORDER BY key');
    const settings = {};
    result.rows.forEach((r) => { settings[r.key] = r.value; });
    res.json({ success: true, settings });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

router.get('/:key', async (req, res) => {
  try {
    const { key } = req.params;
    const result = await pool.query('SELECT key, value FROM settings WHERE key = $1', [key]);
    if (result.rows.length === 0) return res.status(404).json({ success: false, message: 'Impostazione non trovata' });
    res.json({ success: true, key: result.rows[0].key, value: result.rows[0].value });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

router.put('/', authenticate, isAdmin, async (req, res) => {
  try {
    const settings = req.body;
    for (const [key, value] of Object.entries(settings)) {
      await pool.query(`INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW()`, [key, String(value)]);
    }
    res.json({ success: true, message: 'Impostazioni salvate' });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

router.post('/upload-logo', authenticate, isAdmin, upload.single('logo'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'Nessun file caricato' });
    const logoUrl = req.file.path;
    await pool.query(`INSERT INTO settings (key, value, description, updated_at, updated_by) VALUES ('company_logo_url', $1, 'URL logo azienda', NOW(), $2) ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = NOW(), updated_by = $2`, [logoUrl, req.user.id]);
    res.json({ success: true, message: 'Logo caricato', logo_url: logoUrl });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

router.delete('/remove-logo', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query("SELECT value FROM settings WHERE key = 'company_logo_url'");
    if (result.rows.length > 0 && result.rows[0].value) {
      const url = result.rows[0].value;
      if (url.includes('cloudinary')) {
        try {
          const parts = url.split('/');
          const filename = parts.pop().split('.')[0];
          await cloudinary.uploader.destroy(`azimut/logos/${filename}`);
        } catch (e) { console.warn('Impossibile eliminare file logo da Cloudinary:', e.message); }
      }
    }
    await pool.query(`INSERT INTO settings (key, value, description, updated_at) VALUES ('company_logo_url', '', 'URL logo azienda', NOW()) ON CONFLICT (key) DO UPDATE SET value = '', updated_at = NOW()`);
    res.json({ success: true, message: 'Logo rimosso' });
  } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

module.exports = router;