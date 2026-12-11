// routes/trash.js
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

// Mappatura tipo -> tabella reale
const TYPE_MAP = {
  clients: 'clients',
  suppliers: 'suppliers',
  products: 'products',
  categories: 'categories',
  quotes: 'quotes',
  invoices: 'invoices',
  purchase_invoices: 'purchase_invoices',
  ddt: 'ddt',
  orders: 'orders',
  counter_sales: 'counter_sales',
  campaigns: 'campaigns',
  whatsapp_group_messages: 'whatsapp_group_messages',
};

// Etichette per il frontend
const LABELS = {
  clients: 'Clienti',
  suppliers: 'Fornitori',
  products: 'Articoli',
  categories: 'Categorie',
  quotes: 'Preventivi',
  invoices: 'Fatture',
  purchase_invoices: 'Fatture Acquisto',
  ddt: 'DDT',
  orders: 'Ordini',
  counter_sales: 'Vendite Banco',
  campaigns: 'Campagne',
  whatsapp_group_messages: 'WhatsApp Gruppo',
};

// GET /api/trash - Elenco TUTTI gli elementi cestinati
router.get('/', authenticate, isAdmin, async (req, res) => {
  try {
    const all = [];

    for (const [type, table] of Object.entries(TYPE_MAP)) {
      try {
        // Ogni tabella ha colonne diverse: prendiamo solo id + deleted_at + proviamo alcune colonne comuni
        const result = await pool.query(`
          SELECT id, deleted_at
          FROM ${table}
          WHERE deleted_at IS NOT NULL
          ORDER BY deleted_at DESC
          LIMIT 100
        `);

        for (const row of result.rows) {
          all.push({
            type,
            label: LABELS[type],
            id: row.id,
            deleted_at: row.deleted_at,
          });
        }
      } catch (err) {
        // Se la tabella non ha deleted_at o ha problemi, la saltiamo
        console.warn(`Skip trash ${type}:`, err.message);
      }
    }

    // Ordina tutti per data eliminazione
    all.sort((a, b) => new Date(b.deleted_at) - new Date(a.deleted_at));

    res.json({ success: true, items: all, total: all.length });

  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/trash/:type/:id/restore - Ripristina elemento
router.post('/:type/:id/restore', authenticate, isAdmin, async (req, res) => {
  try {
    const { type, id } = req.params;
    const table = TYPE_MAP[type];

    if (!table) {
      return res.status(400).json({ success: false, message: 'Tipo non valido' });
    }

    const result = await pool.query(
      `UPDATE ${table} SET deleted_at = NULL WHERE id = $1 RETURNING id`,
      [id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Elemento non trovato' });
    }

    res.json({ success: true, message: 'Elemento ripristinato' });

  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// DELETE /api/trash/:type/:id - Cancellazione DEFINITIVA
router.delete('/:type/:id', authenticate, isAdmin, async (req, res) => {
  try {
    const { type, id } = req.params;
    const table = TYPE_MAP[type];

    if (!table) {
      return res.status(400).json({ success: false, message: 'Tipo non valido' });
    }

    const result = await pool.query(
      `DELETE FROM ${table} WHERE id = $1 RETURNING id`,
      [id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Elemento non trovato' });
    }

    res.json({ success: true, message: 'Elemento eliminato definitivamente' });

  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;
