// routes/company.js
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

// GET /api/company - Leggi dati azienda
router.get('/', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM company_settings LIMIT 1');
    res.json({ success: true, company: result.rows[0] || {} });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// PUT /api/company - Salva dati azienda
router.put('/', authenticate, isAdmin, async (req, res) => {
  try {
    const {
      ragione_sociale, indirizzo, citta, cap, provincia,
      partita_iva, codice_fiscale, codice_univoco, iban, pec, telefono, email, sito_web
    } = req.body;

    const existing = await pool.query('SELECT id FROM company_settings LIMIT 1');

    if (existing.rows.length > 0) {
      await pool.query(`
        UPDATE company_settings SET
          ragione_sociale = $1, indirizzo = $2, citta = $3, cap = $4, provincia = $5,
          partita_iva = $6, codice_fiscale = $7, codice_univoco = $8, iban = $9, pec = $10, telefono = $11,
          email = $12, sito_web = $13, updated_at = NOW()
        WHERE id = $14
      `, [
        ragione_sociale, indirizzo, citta, cap, provincia,
        partita_iva, codice_fiscale, codice_univoco, iban, pec, telefono, email, sito_web,
        existing.rows[0].id
      ]);
    } else {
      await pool.query(`
        INSERT INTO company_settings (
          ragione_sociale, indirizzo, citta, cap, provincia,
          partita_iva, codice_fiscale, codice_univoco, iban, pec, telefono, email, sito_web
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      `, [
        ragione_sociale, indirizzo, citta, cap, provincia,
        partita_iva, codice_fiscale, codice_univoco, iban, pec, telefono, email, sito_web
      ]);
    }

    res.json({ success: true, message: 'Dati azienda salvati' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;