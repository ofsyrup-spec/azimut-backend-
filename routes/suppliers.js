// routes/suppliers.js
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

// ============================================================
// MULTER — Upload logo fornitori
// ============================================================
const SUPPLIER_LOGO_DIR = 'C:/uploads/suppliers';

if (!fs.existsSync(SUPPLIER_LOGO_DIR)) {
  fs.mkdirSync(SUPPLIER_LOGO_DIR, { recursive: true });
}

const storageSupplier = multer.diskStorage({
  destination: (req, file, cb) => {
    if (!fs.existsSync(SUPPLIER_LOGO_DIR)) {
      fs.mkdirSync(SUPPLIER_LOGO_DIR, { recursive: true });
    }
    cb(null, SUPPLIER_LOGO_DIR);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `supplier-${req.params.id}${ext}`);
  },
});

const uploadSupplier = multer({
  storage: storageSupplier,
  limits: { fileSize: 1024 * 1024 }, // 1 MB
  fileFilter: (req, file, cb) => {
    const allowed = ['.png', '.jpg', '.jpeg', '.svg', '.webp'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (!allowed.includes(ext)) {
      return cb(new Error('Formato non supportato. Usa PNG, JPG, SVG o WEBP.'));
    }
    cb(null, true);
  },
});

// Helper
const toNull = (v) => {
  if (v === undefined || v === null) return null;
  if (typeof v === 'string' && v.trim() === '') return null;
  return v;
};

const toFloat = (v) => {
  const n = toNull(v);
  if (n === null) return null;
  const parsed = parseFloat(n);
  return isNaN(parsed) ? null : parsed;
};

// ============================================================
// ROTTE FISSE (devono stare PRIMA di /:id)
// ============================================================

// GET /api/suppliers/homepage/list - Fornitori in home
router.get('/homepage/list', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, name, logo_url, show_on_homepage, homepage_order
      FROM suppliers
      WHERE show_on_homepage = TRUE AND deleted_at IS NULL
      ORDER BY homepage_order, id
    `);
    res.json({ success: true, suppliers: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/suppliers/homepage/reorder
router.post('/homepage/reorder', authenticate, isAdmin, async (req, res) => {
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
        'UPDATE suppliers SET homepage_order = $1 WHERE id = $2',
        [i, order[i]]
      );
    }

    await dbClient.query('COMMIT');
    res.json({ success: true, message: 'Ordine home aggiornato' });
  } catch (error) {
    await dbClient.query('ROLLBACK');
    res.status(500).json({ success: false, error: error.message });
  } finally {
    dbClient.release();
  }
});

// ============================================================
// CRUD FORNITORI
// ============================================================

// GET /api/suppliers - Lista fornitori
router.get('/', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT *
      FROM suppliers
      WHERE deleted_at IS NULL
      ORDER BY name
    `);
    res.json({ success: true, suppliers: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/suppliers/:id
router.get('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      'SELECT * FROM suppliers WHERE id = $1 AND deleted_at IS NULL',
      [id]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Fornitore non trovato' });
    }
    res.json({ success: true, supplier: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/suppliers - Crea fornitore
router.post('/', authenticate, isAdmin, async (req, res) => {
  try {
    const {
      name, vat_number, fiscal_code, address, city, postal_code, province,
      phone, email, pec, sdi_code, payment_terms, default_payment_method_id,
      margin_percent, is_active,
    } = req.body;

    if (!name || name.trim() === '') {
      return res.status(400).json({ success: false, message: 'Nome obbligatorio' });
    }

    const result = await pool.query(`
      INSERT INTO suppliers (
        name, vat_number, fiscal_code, address, city, postal_code, province,
        phone, email, pec, sdi_code, payment_terms, default_payment_method_id,
        margin_percent, is_active
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11, $12, $13,
        $14, COALESCE($15, TRUE)
      )
      RETURNING id, name
    `, [
      name.trim(),
      toNull(vat_number), toNull(fiscal_code), toNull(address), toNull(city),
      toNull(postal_code), toNull(province),
      toNull(phone), toNull(email), toNull(pec), toNull(sdi_code),
      toNull(payment_terms), toNull(default_payment_method_id),
      toFloat(margin_percent) || 15,
      is_active,
    ]);

    res.json({ success: true, message: 'Fornitore creato', supplier: result.rows[0] });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(400).json({ success: false, message: 'Fornitore già esistente' });
    }
    res.status(500).json({ success: false, error: error.message });
  }
});

// PUT /api/suppliers/:id - Modifica fornitore
router.put('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const {
      name, vat_number, fiscal_code, address, city, postal_code, province,
      phone, email, pec, sdi_code, payment_terms, default_payment_method_id,
      margin_percent, is_active,
    } = req.body;

    const result = await pool.query(`
      UPDATE suppliers SET
        name = COALESCE($1, name),
        vat_number = $2,
        fiscal_code = $3,
        address = $4,
        city = $5,
        postal_code = $6,
        province = $7,
        phone = $8,
        email = $9,
        pec = $10,
        sdi_code = $11,
        payment_terms = $12,
        default_payment_method_id = $13,
        margin_percent = COALESCE($14, margin_percent),
        is_active = COALESCE($15, is_active),
        updated_at = NOW()
      WHERE id = $16 AND deleted_at IS NULL
      RETURNING id
    `, [
      toNull(name),
      toNull(vat_number), toNull(fiscal_code), toNull(address), toNull(city),
      toNull(postal_code), toNull(province),
      toNull(phone), toNull(email), toNull(pec), toNull(sdi_code),
      toNull(payment_terms), toNull(default_payment_method_id),
      toFloat(margin_percent), is_active,
      id,
    ]);

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Fornitore non trovato' });
    }

    res.json({ success: true, message: 'Fornitore aggiornato' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// DELETE /api/suppliers/:id - Soft delete
router.delete('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const result = await pool.query(`
      UPDATE suppliers SET deleted_at = NOW()
      WHERE id = $1 AND deleted_at IS NULL
      RETURNING id
    `, [id]);

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Fornitore non trovato' });
    }

    res.json({ success: true, message: 'Fornitore spostato nel cestino' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// LOGO FORNITORE + VETRINA HOME
// ============================================================

// POST /api/suppliers/:id/upload-logo
router.post('/:id/upload-logo', authenticate, isAdmin, uploadSupplier.single('logo'), async (req, res) => {
  try {
    const { id } = req.params;

    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Nessun file caricato' });
    }

    const logoUrl = `/uploads/suppliers/${req.file.filename}`;

    await pool.query(
      'UPDATE suppliers SET logo_url = $1, updated_at = NOW() WHERE id = $2',
      [logoUrl, id]
    );

    res.json({ success: true, message: 'Logo caricato', logo_url: logoUrl });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// DELETE /api/suppliers/:id/remove-logo
router.delete('/:id/remove-logo', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const result = await pool.query(
      'SELECT logo_url FROM suppliers WHERE id = $1',
      [id]
    );

    if (result.rowCount > 0 && result.rows[0].logo_url) {
      const oldPath = result.rows[0].logo_url.replace('/uploads/', 'C:/uploads/');
      try {
        if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
      } catch (e) {
        console.warn('Impossibile cancellare file logo:', e.message);
      }
    }

    await pool.query(
      'UPDATE suppliers SET logo_url = NULL, updated_at = NOW() WHERE id = $1',
      [id]
    );

    res.json({ success: true, message: 'Logo rimosso' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// PUT /api/suppliers/:id/toggle-homepage
router.put('/:id/toggle-homepage', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { show } = req.body;

    const countRes = await pool.query(
      'SELECT COUNT(*) FROM suppliers WHERE show_on_homepage = TRUE'
    );
    const currentCount = parseInt(countRes.rows[0].count, 10);

    const current = await pool.query(
      'SELECT show_on_homepage FROM suppliers WHERE id = $1',
      [id]
    );

    if (current.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Fornitore non trovato' });
    }

    if (show && !current.rows[0].show_on_homepage && currentCount >= 8) {
      return res.status(400).json({
        success: false,
        message: 'Massimo 8 loghi in home. Rimuovine uno prima di aggiungere.',
      });
    }

    let nextOrder = 0;
    if (show) {
      const maxRes = await pool.query(
        'SELECT COALESCE(MAX(homepage_order), -1) + 1 AS next FROM suppliers WHERE show_on_homepage = TRUE'
      );
      nextOrder = maxRes.rows[0].next;
    }

    const result = await pool.query(`
      UPDATE suppliers SET
        show_on_homepage = $1,
        homepage_order = CASE WHEN $1 THEN $2 ELSE 0 END,
        updated_at = NOW()
      WHERE id = $3
      RETURNING id, name, show_on_homepage, homepage_order
    `, [show, nextOrder, id]);

    res.json({
      success: true,
      message: show ? 'Aggiunto in home' : 'Rimosso dalla home',
      supplier: result.rows[0],
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;