// routes/contactMessages.js
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

// POST /api/contact - Invia messaggio (cliente)
router.post('/', authenticate, async (req, res) => {
  try {
    const { subject, message, category, parent_message_id } = req.body;
    const userId = req.user.id;

    const validCategories = ['info_prodotti', 'supporto', 'reclamo', 'altro'];
    if (!validCategories.includes(category)) {
      return res.status(400).json({ success: false, message: 'Categoria non valida' });
    }

    const client = await pool.query(
      'SELECT id, company_name, email, phone FROM clients WHERE user_id = $1',
      [userId]
    );

    let clientId = null, senderName = 'Anonimo', senderEmail = null, senderPhone = null;

    if (client.rows.length > 0) {
      clientId = client.rows[0].id;
      senderName = client.rows[0].company_name;
      senderEmail = client.rows[0].email;
      senderPhone = client.rows[0].phone;
    }

    let parentMessage = null;
    if (parent_message_id) {
      parentMessage = (await pool.query(
        'SELECT id, subject FROM contact_messages WHERE id = $1',
        [parent_message_id]
      )).rows[0];
    }

    const result = await pool.query(`
      INSERT INTO contact_messages (
        client_id, sender_name, sender_email, sender_phone,
        category, subject, message, parent_message_id
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING id
    `, [clientId, senderName, senderEmail, senderPhone, category, subject, message, parent_message_id || null]);

    const messageId = result.rows[0].id;

    // Notifica admin
    const notifTitle = parentMessage
      ? `↩️ Risposta a: ${parentMessage.subject}`
      : `📞 Nuovo messaggio: ${subject}`;

    await pool.query(`
      INSERT INTO notifications (user_id, type, title, message, link, metadata)
      VALUES (1, 'new_contact_message', $1, $2, $3, $4)
    `, [notifTitle, `Da: ${senderName}`, `/admin/messaggi/${messageId}`, JSON.stringify({ message_id: messageId })]);

    res.json({ success: true, message: 'Messaggio inviato', message_id: messageId });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/contact/admin/messages - Lista messaggi (admin)
router.get('/admin/messages', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT 
        cm.*,
        c.company_name AS client_name
      FROM contact_messages cm
      LEFT JOIN clients c ON c.id = cm.client_id
      WHERE cm.parent_message_id IS NULL
      ORDER BY cm.created_at DESC
      LIMIT 100
    `);

    const stats = (await pool.query(`
      SELECT 
        COUNT(*) AS total,
        COUNT(CASE WHEN is_read = FALSE THEN 1 END) AS unread
      FROM contact_messages
    `)).rows[0];

    res.json({ success: true, messages: result.rows, stats });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// PUT /api/contact/admin/messages/:id/read
router.put('/admin/messages/:id/read', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query(`
      UPDATE contact_messages SET
        is_read = TRUE, read_at = NOW(), read_by = $1
      WHERE id = $2
    `, [req.user.id, id]);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/contact/admin/messages/:id/reply
router.post('/admin/messages/:id/reply', authenticate, isAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { reply_message } = req.body;

    const message = (await pool.query('SELECT * FROM contact_messages WHERE id = $1', [id])).rows[0];
    if (!message) {
      return res.status(404).json({ success: false, message: 'Messaggio non trovato' });
    }

    await pool.query(`
      UPDATE contact_messages SET
        replied = TRUE, replied_at = NOW(), replied_by = $1, reply_message = $2,
        is_read = TRUE, read_at = COALESCE(read_at, NOW())
      WHERE id = $3
    `, [req.user.id, reply_message, id]);

    // Notifica al cliente
    if (message.client_id) {
      const clientUser = (await pool.query(
        'SELECT user_id FROM clients WHERE id = $1',
        [message.client_id]
      )).rows[0];

      if (clientUser?.user_id) {
        await pool.query(`
          INSERT INTO notifications (user_id, type, title, message, link, metadata)
          VALUES ($1, 'message_reply', $2, $3, $4, $5)
        `, [
          clientUser.user_id,
          `📞 Hai una risposta: ${message.subject}`,
          `Oggetto: ${message.subject}`,
          `/messaggio/${id}`,
          JSON.stringify({ message_id: id })
        ]);
      }
    }

    res.json({ success: true, message: 'Risposta inviata' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/contact/my-messages/:id - Cliente vede il suo messaggio
router.get('/my-messages/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    const client = (await pool.query(
      'SELECT id FROM clients WHERE user_id = $1',
      [userId]
    )).rows[0];

    if (!client) {
      return res.status(403).json({ success: false, message: 'Accesso negato' });
    }

    const result = await pool.query(`
      SELECT id, category, subject, message,
        replied, replied_at, reply_message, created_at
      FROM contact_messages
      WHERE id = $1 AND client_id = $2
    `, [id, client.id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Messaggio non trovato' });
    }

    await pool.query('UPDATE contact_messages SET client_seen = TRUE, client_seen_at = NOW() WHERE id = $1', [id]);

    res.json({ success: true, message: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;
