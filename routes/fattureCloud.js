// routes/fattureCloud.js
const express = require('express');
const router = express.Router();
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

const FIC_API_URL = 'https://api-v2.fattureincloud.it';
const FIC_TOKEN = process.env.FIC_API_TOKEN || null;
const FIC_COMPANY_ID = process.env.FIC_COMPANY_ID || null;

const isConfigured = () => !!(FIC_TOKEN && FIC_COMPANY_ID);

const ficFetch = async (endpoint, options = {}) => {
  if (!isConfigured()) throw new Error('Fatture in Cloud non configurato.');
  const url = `${FIC_API_URL}${endpoint}`;
  const headers = {
    'Authorization': `Bearer ${FIC_TOKEN}`,
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  const response = await fetch(url, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const errorMsg = data?.error?.message || data?.message || `HTTP ${response.status}`;
    throw new Error(`FiC API: ${errorMsg}`);
  }
  return data;
};

// ============================================================
// GET /status
// ============================================================
router.get('/status', authenticate, isAdmin, async (req, res) => {
  try {
    if (!isConfigured()) return res.json({ success: true, configured: false });
    try {
      const data = await ficFetch(`/c/${FIC_COMPANY_ID}/company/info`);
      return res.json({
        success: true,
        configured: true,
        connected: true,
        company: { name: data?.data?.name || 'N/D', vat_number: data?.data?.vat_number || 'N/D' },
      });
    } catch (apiErr) {
      return res.json({ success: true, configured: true, connected: false, error: apiErr.message });
    }
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /invoices (Fatture Vendita)
// ============================================================
router.get('/invoices', authenticate, isAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, invoice_number, invoice_date, client_company, total_gross, fic_status, fic_id, fic_sent_at, fic_error
      FROM invoices WHERE deleted_at IS NULL
      ORDER BY invoice_date DESC, id DESC LIMIT 200
    `);
    res.json({ success: true, configured: isConfigured(), invoices: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /supplier-invoices (Legge gli acquisti dal DB locale)
// ============================================================
router.get('/supplier-invoices', authenticate, isAdmin, async (req, res) => {
  try {
    // Usiamo 'status' invece di 'fic_status'
    const result = await pool.query(`
      SELECT id, invoice_number, invoice_date, supplier_name, total_gross, status
      FROM purchase_invoices
      ORDER BY invoice_date DESC, id DESC LIMIT 200
    `);
    res.json({ success: true, documents: result.rows });
  } catch (error) {
    console.error('[GET /fatture-cloud/supplier-invoices]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// POST /sync-supplier-invoices (Scarica da FiC)
// ============================================================
router.post('/sync-supplier-invoices', authenticate, isAdmin, async (req, res) => {
  try {
    if (!isConfigured()) return res.status(400).json({ success: false, error: 'FiC non configurato.' });

    const data = await ficFetch(`/c/${FIC_COMPANY_ID}/received_documents?type=expense&per_page=100`);
    const documents = data.data || [];
    let importati = 0;
    let aggiornati = 0;

    for (const doc of documents) {
      const checkExist = await pool.query('SELECT id FROM purchase_invoices WHERE invoice_number = $1 AND supplier_name = $2', [doc.number, doc.entity?.name]);
      
      const supplierName = doc.entity?.name || 'Fornitore Sconosciuto';
      const invoiceNumber = doc.number || '';
      const invoiceDate = doc.date || null;
      const totalNet = doc.amount_net || 0;
      const totalVat = doc.amount_vat || 0;
      const totalGross = doc.amount_gross || 0;

      if (checkExist.rows.length > 0) {
        // Usiamo 'status' invece di 'fic_status'
        await pool.query(`
          UPDATE purchase_invoices 
          SET total_gross = $1, status = 'sincronizzata'
          WHERE id = $2
        `, [totalGross, checkExist.rows[0].id]);
        aggiornati++;
      } else {
        // Usiamo 'status' invece di 'fic_status'
        await pool.query(`
          INSERT INTO purchase_invoices (
            invoice_number, invoice_date, supplier_name, 
            subtotal_net, iva_amount, total_gross, status, created_at
          ) VALUES ($1, $2, $3, $4, $5, $6, 'sincronizzata', NOW())
        `, [invoiceNumber, invoiceDate, supplierName, totalNet, totalVat, totalGross]);
        importati++;
      }
    }

    res.json({
      success: true,
      message: `Sincronizzazione completata. ${importati} nuove fatture, ${aggiornati} aggiornate.`,
    });
  } catch (error) {
    console.error('[POST /fatture-cloud/sync-supplier-invoices]', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Rotta invio finta (per far funzionare il pulsante)
router.post('/send-batch', authenticate, isAdmin, async (req, res) => {
  const { invoice_ids } = req.body;
  res.json({ success: true, message: `Invio simulato di ${invoice_ids?.length || 0} fatture.`, sent: invoice_ids?.length || 0 });
});

module.exports = router;
