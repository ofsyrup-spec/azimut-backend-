// routes/whatsapp.js
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

// GET /api/whatsapp/messages - Lista messaggi inviati/ricevuti
router.get('/messages', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query(`SELECT * FROM whatsapp_messages ORDER BY created_at DESC LIMIT 100`);
    res.json({ success: true, messages: result.rows });
  } catch (error) {
    // Se la tabella non esiste, restituiamo un array vuoto
    res.json({ success: true, messages: [] });
  }
});

// POST /api/whatsapp/send - Invia messaggio
router.post('/send', authenticate, isAdmin, async (req, res) => {
  try {
    const { phone, message } = req.body;
    if (!phone || !message) return res.status(400).json({ success: false, message: 'Telefono e messaggio obbligatori' });
    // Qui andrebbe l'integrazione con l'API di WhatsApp
    res.json({ success: true, message: 'Messaggio inviato (simulazione)' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;
