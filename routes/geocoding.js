// routes/geocoding.js
// Geocoding indirizzi → coordinate GPS (Nominatim/OpenStreetMap)
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

// ============================================================
// Nominatim helper — converte indirizzo → coordinate
// ============================================================
const geocodeAddress = async (address) => {
  if (!address || !address.trim()) {
    throw new Error('Indirizzo vuoto');
  }

  const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(address)}&limit=1&countrycodes=it`;

  const response = await fetch(url, {
    headers: {
      'User-Agent': 'CatalogoRicambi/1.0 (contact: admin@catalogo.local)',
    },
  });

  if (!response.ok) {
    throw new Error(`Nominatim HTTP ${response.status}`);
  }

  const data = await response.json();
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error('Indirizzo non trovato');
  }

  const r = data[0];
  return {
    lat: parseFloat(r.lat),
    lng: parseFloat(r.lon),
    formatted: r.display_name,
  };
};

// ============================================================
// POST /api/geocoding/ddt/:id
// Geocodifica l'indirizzo di un DDT e salva le coordinate
// ============================================================
router.post('/ddt/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const ddtId = parseInt(req.params.id, 10);
    if (isNaN(ddtId)) {
      return res.status(400).json({ success: false, error: 'ddtId non valido' });
    }

    const ddtRes = await pool.query(
      'SELECT id, ddt_number, recipient_name, recipient_address FROM ddt WHERE id = $1::int AND deleted_at IS NULL',
      [ddtId]
    );
    if (ddtRes.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'DDT non trovato' });
    }
    const ddt = ddtRes.rows[0];

    if (!ddt.recipient_address) {
      return res.status(400).json({ success: false, error: 'DDT senza indirizzo' });
    }

    console.log(`🌍 Geocoding: "${ddt.recipient_address}"`);
    const geo = await geocodeAddress(ddt.recipient_address);
    console.log(`   ✅ Trovato: ${geo.lat}, ${geo.lng}`);

    await pool.query(`
      UPDATE ddt SET
        destination_lat = $1::numeric,
        destination_lng = $2::numeric,
        destination_formatted = $3::text,
        geocoded_at = NOW()
      WHERE id = $4::int
    `, [geo.lat, geo.lng, geo.formatted, ddtId]);

    res.json({
      success: true,
      ddt_id: ddtId,
      address: ddt.recipient_address,
      coordinates: { lat: geo.lat, lng: geo.lng },
      formatted: geo.formatted,
    });
  } catch (error) {
    console.error('[POST /geocoding/ddt/:id]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /api/geocoding/batch
// Geocodifica tutti i DDT attivi senza coordinate
// Body: { limit: 10 }
// ============================================================
router.post('/batch', authenticate, isAdmin, async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.body.limit, 10) || 10, 50);

    const list = await pool.query(`
      SELECT id, ddt_number, recipient_address
      FROM ddt
      WHERE deleted_at IS NULL
        AND destination_lat IS NULL
        AND recipient_address IS NOT NULL
        AND status NOT IN ('consegnato', 'fallito')
      ORDER BY id DESC
      LIMIT $1::int
    `, [limit]);

    const results = { total: list.rows.length, ok: 0, errors: 0, details: [] };

    for (const ddt of list.rows) {
      try {
        if (results.ok + results.errors > 0) {
          await new Promise((r) => setTimeout(r, 1100));
        }

        const geo = await geocodeAddress(ddt.recipient_address);
        await pool.query(`
          UPDATE ddt SET
            destination_lat = $1::numeric,
            destination_lng = $2::numeric,
            destination_formatted = $3::text,
            geocoded_at = NOW()
          WHERE id = $4::int
        `, [geo.lat, geo.lng, geo.formatted, ddt.id]);

        results.ok++;
        results.details.push({
          id: ddt.id,
          ddt_number: ddt.ddt_number,
          status: 'ok',
          coords: { lat: geo.lat, lng: geo.lng },
        });
      } catch (err) {
        results.errors++;
        results.details.push({
          id: ddt.id,
          ddt_number: ddt.ddt_number,
          status: 'error',
          error: err.message,
        });
      }
    }

    res.json({
      success: true,
      message: `${results.ok} geocodificati, ${results.errors} errori`,
      ...results,
    });
  } catch (error) {
    console.error('[POST /geocoding/batch]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/geocoding/search?q=Via+del+Corso+Roma
// Ricerca libera (utility admin)
// ============================================================
router.get('/search', authenticate, isAdmin, async (req, res) => {
  try {
    const { q } = req.query;
    if (!q || q.trim().length < 3) {
      return res.status(400).json({ success: false, error: 'Query troppo corta' });
    }

    const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(q)}&limit=5&countrycodes=it`;
    const response = await fetch(url, {
      headers: { 'User-Agent': 'CatalogoRicambi/1.0 (contact: admin@catalogo.local)' },
    });

    const data = await response.json();
    res.json({
      success: true,
      results: data.map((r) => ({
        lat: parseFloat(r.lat),
        lng: parseFloat(r.lon),
        formatted: r.display_name,
      })),
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;