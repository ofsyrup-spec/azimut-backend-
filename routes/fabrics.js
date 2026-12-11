// routes/fabrics.js
// Gestione catalogo tessuti (fabrics) + foto multiple
const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

// ============================================================
// UPLOAD CONFIG
// ============================================================
const UPLOADS_DIR = 'C:/uploads/fabrics';
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const fabricId = req.params.id || req.body.fabricId || 'temp';
    const dir = path.join(UPLOADS_DIR, String(fabricId));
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
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) cb(null, true);
    else cb(new Error('Formato non supportato (JPG, PNG, WEBP, GIF)'));
  },
});

// ============================================================
// GET /api/fabrics — Lista tessuti
// ============================================================
router.get('/', authenticate, async (req, res) => {
  try {
    const search = (req.query.q || '').trim();

    let query = `
      SELECT
        f.id, f.code, f.name, f.description, f.notes, f.is_active,
        f.created_at, f.updated_at,
        (SELECT COUNT(*) FROM fabric_images WHERE fabric_id = f.id) AS images_count,
        (SELECT url FROM fabric_images WHERE fabric_id = f.id AND is_primary = TRUE LIMIT 1) AS primary_image,
        (SELECT COUNT(*) FROM product_option_values WHERE fabric_id = f.id) AS used_in
      FROM fabrics f
    `;
    const params = [];

    if (search) {
      query += ` WHERE f.name ILIKE $1 OR f.code ILIKE $1 OR f.description ILIKE $1`;
      params.push(`%${search}%`);
    }

    query += ` ORDER BY f.name ASC`;

    const result = await pool.query(query, params);
    res.json({ success: true, fabrics: result.rows });
  } catch (error) {
    console.error('[GET /fabrics]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/fabrics/:id — Dettaglio tessuto + foto
// ============================================================
router.get('/:id', authenticate, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ success: false, error: 'ID non valido' });

    const fabricRes = await pool.query(
      'SELECT * FROM fabrics WHERE id = $1::int',
      [id]
    );
    if (fabricRes.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Tessuto non trovato' });
    }

    const imagesRes = await pool.query(`
      SELECT id, url, alt_text, position, is_primary, created_at
      FROM fabric_images
      WHERE fabric_id = $1::int
      ORDER BY is_primary DESC, position ASC, id ASC
    `, [id]);

    res.json({
      success: true,
      fabric: fabricRes.rows[0],
      images: imagesRes.rows,
    });
  } catch (error) {
    console.error('[GET /fabrics/:id]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/fabrics — Crea tessuto
// ============================================================
router.post('/', authenticate, isAdmin, async (req, res) => {
  try {
    const { code, name, description, notes } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, error: 'Nome obbligatorio' });
    }

    const result = await pool.query(`
      INSERT INTO fabrics (code, name, description, notes, is_active)
      VALUES ($1::varchar, $2::varchar, $3::text, $4::text, TRUE)
      RETURNING *
    `, [
      code ? code.trim() : null,
      name.trim(),
      description || null,
      notes || null,
    ]);

    res.json({ success: true, fabric: result.rows[0] });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(400).json({ success: false, error: 'Codice già esistente' });
    }
    console.error('[POST /fabrics]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// PUT /api/fabrics/:id — Modifica tessuto
// ============================================================
router.put('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ success: false, error: 'ID non valido' });

    const { code, name, description, notes, is_active } = req.body;

    const result = await pool.query(`
      UPDATE fabrics SET
        code = COALESCE($1::varchar, code),
        name = COALESCE($2::varchar, name),
        description = $3::text,
        notes = $4::text,
        is_active = COALESCE($5::boolean, is_active),
        updated_at = NOW()
      WHERE id = $6::int
      RETURNING *
    `, [
      code || null,
      name || null,
      description || null,
      notes || null,
      typeof is_active === 'boolean' ? is_active : null,
      id,
    ]);

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Tessuto non trovato' });
    }

    res.json({ success: true, fabric: result.rows[0] });
  } catch (error) {
    console.error('[PUT /fabrics/:id]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// DELETE /api/fabrics/:id — Elimina tessuto
// ============================================================
router.delete('/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ success: false, error: 'ID non valido' });

    // Controlla se è usato in qualche variante
    const used = await pool.query(
      'SELECT COUNT(*) AS cnt FROM product_option_values WHERE fabric_id = $1::int',
      [id]
    );
    if (parseInt(used.rows[0].cnt, 10) > 0) {
      return res.status(400).json({
        success: false,
        error: `Tessuto usato in ${used.rows[0].cnt} varianti. Rimuovilo prima di eliminarlo.`,
      });
    }

    // Elimina le foto dal disco
    const images = await pool.query(
      'SELECT url FROM fabric_images WHERE fabric_id = $1::int',
      [id]
    );
    for (const img of images.rows) {
      const filePath = path.join('C:/uploads', img.url.replace('/uploads/', ''));
      try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch (e) {
        console.error('Errore eliminazione file:', e.message);
      }
    }

    await pool.query('DELETE FROM fabrics WHERE id = $1::int', [id]);
    res.json({ success: true, message: 'Tessuto eliminato' });
  } catch (error) {
    console.error('[DELETE /fabrics/:id]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/fabrics/:id/images — Upload foto
// ============================================================
router.post('/:id/images', authenticate, isAdmin, upload.array('images', 20), async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ success: false, error: 'ID non valido' });

    const fab = await pool.query('SELECT id FROM fabrics WHERE id = $1::int', [id]);
    if (fab.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Tessuto non trovato' });
    }

    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ success: false, error: 'Nessun file caricato' });
    }

    const maxPos = await pool.query(
      'SELECT COALESCE(MAX(position), -1) + 1 AS next FROM fabric_images WHERE fabric_id = $1::int',
      [id]
    );
    let nextPos = maxPos.rows[0].next;

    const primaryCheck = await pool.query(
      'SELECT id FROM fabric_images WHERE fabric_id = $1::int AND is_primary = TRUE',
      [id]
    );
    let hasPrimary = primaryCheck.rows.length > 0;

    const inserted = [];
    for (const file of req.files) {
      const url = `/uploads/fabrics/${id}/${file.filename}`;
      const isPrimary = !hasPrimary;

      const r = await pool.query(`
        INSERT INTO fabric_images (fabric_id, url, alt_text, position, is_primary)
        VALUES ($1::int, $2::text, $3::text, $4::int, $5::boolean)
        RETURNING *
      `, [id, url, file.originalname, nextPos, isPrimary]);

      inserted.push(r.rows[0]);
      nextPos++;
      if (isPrimary) hasPrimary = true;
    }

    res.json({ success: true, images: inserted });
  } catch (error) {
    console.error('[POST /fabrics/:id/images]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// DELETE /api/fabrics/images/:imageId — Elimina foto
// ============================================================
router.delete('/images/:imageId', authenticate, isAdmin, async (req, res) => {
  try {
    const imageId = parseInt(req.params.imageId, 10);
    if (isNaN(imageId)) return res.status(400).json({ success: false, error: 'ID non valido' });

    const r = await pool.query(
      'SELECT fabric_id, url, is_primary FROM fabric_images WHERE id = $1::int',
      [imageId]
    );
    if (r.rows.length === 0) return res.status(404).json({ success: false, error: 'Foto non trovata' });

    const { fabric_id, url, is_primary } = r.rows[0];

    // Elimina file
    const filePath = path.join('C:/uploads', url.replace('/uploads/', ''));
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch (e) {
      console.error('Errore eliminazione file:', e.message);
    }

    await pool.query('DELETE FROM fabric_images WHERE id = $1::int', [imageId]);

    // Se era la principale, promuovi un'altra
    if (is_primary) {
      const next = await pool.query(`
        SELECT id FROM fabric_images
        WHERE fabric_id = $1::int ORDER BY position ASC, id ASC LIMIT 1
      `, [fabric_id]);
      if (next.rows.length > 0) {
        await pool.query(
          'UPDATE fabric_images SET is_primary = TRUE WHERE id = $1::int',
          [next.rows[0].id]
        );
      }
    }

    res.json({ success: true, message: 'Foto eliminata' });
  } catch (error) {
    console.error('[DELETE /fabrics/images/:imageId]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/fabrics/images/:imageId/primary — Imposta principale
// ============================================================
router.post('/images/:imageId/primary', authenticate, isAdmin, async (req, res) => {
  try {
    const imageId = parseInt(req.params.imageId, 10);
    if (isNaN(imageId)) return res.status(400).json({ success: false, error: 'ID non valido' });

    const r = await pool.query('SELECT fabric_id FROM fabric_images WHERE id = $1::int', [imageId]);
    if (r.rows.length === 0) return res.status(404).json({ success: false, error: 'Foto non trovata' });

    const fabricId = r.rows[0].fabric_id;

    await pool.query('UPDATE fabric_images SET is_primary = FALSE WHERE fabric_id = $1::int', [fabricId]);
    await pool.query('UPDATE fabric_images SET is_primary = TRUE WHERE id = $1::int', [imageId]);

    res.json({ success: true, message: 'Foto principale aggiornata' });
  } catch (error) {
    console.error('[POST /fabrics/images/:imageId/primary]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;