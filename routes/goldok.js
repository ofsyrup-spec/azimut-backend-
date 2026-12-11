// routes/goldok.js
const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

// ============================================================
// CONFIGURAZIONE
// ============================================================
const BASE_EXPORT_DIR = 'C:/wwwroot/catalogo-backend/export';

if (!fs.existsSync(BASE_EXPORT_DIR)) {
  fs.mkdirSync(BASE_EXPORT_DIR, { recursive: true });
}

// Helper: timestamp per nome file
const timestamp = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}-${String(d.getMinutes()).padStart(2, '0')}`;
};

// Helper: genera percorso cartella Anno/Mese/Giorno
const getExportPath = (tipo, programma) => {
  const d = new Date();
  const anno = String(d.getFullYear());
  const mese = String(d.getMonth() + 1).padStart(2, '0');
  const giorno = String(d.getDate()).padStart(2, '0');
  
  // Struttura: /export/[programma]/[tipo]/[anno]/[mese]/[giorno]/
  const dir = path.join(BASE_EXPORT_DIR, programma, tipo, anno, mese, giorno);
  
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
};

// Helper: genera CSV da array di oggetti
const generateCSV = (rows, columns) => {
  if (!rows || rows.length === 0) return '';
  const escape = (val) => {
    if (val === null || val === undefined) return '';
    const str = String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const header = columns.map((c) => escape(c.label)).join(';');
  const body = rows.map((row) => columns.map((c) => escape(row[c.key])).join(';')).join('\r\n');
  return '\uFEFF' + header + '\r\n' + body;
};

// Helper: log su goldok_log
const logExport = async (dataType, filePath, recordsCount, status, error, userId) => {
  try {
    await pool.query(`
      INSERT INTO goldok_log (data_type, file_path, records_count, status, error, created_by)
      VALUES ($1, $2, $3, $4, $5, $6)
    `, [dataType, filePath, recordsCount, status, error, userId]);
  } catch (err) {
    console.error('Errore log goldok:', err.message);
  }
};

// ============================================================
// EXPORT ARTICOLI
// ============================================================
router.get('/export/articoli', authenticate, isAdmin, async (req, res) => {
  const programma = req.query.programma === 'gold' ? 'gold' : 'goldok';
  try {
    const result = await pool.query(`
      SELECT p.code, p.name, p.description, c.name AS category_name, p.brand, p.model,
             p.barcode, p.unit, p.base_price, p.supplier_price, p.vat_rate, COALESCE(i.quantity, 0) AS stock
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN inventory i ON i.product_id = p.id
      WHERE p.is_active = TRUE
      ORDER BY p.code
    `);

    const columns = [
      { key: 'code', label: 'CODICE' }, { key: 'name', label: 'DESCRIZIONE' },
      { key: 'category_name', label: 'CATEGORIA' }, { key: 'brand', label: 'MARCA' },
      { key: 'model', label: 'MODELLO' }, { key: 'barcode', label: 'BARCODE' },
      { key: 'unit', label: 'UM' }, { key: 'base_price', label: 'PREZZO_VENDITA' },
      { key: 'supplier_price', label: 'PREZZO_ACQUISTO' }, { key: 'vat_rate', label: 'IVA' },
      { key: 'stock', label: 'GIACENZA' },
    ];

    const csv = generateCSV(result.rows, columns);
    const filename = `articoli_${timestamp()}.csv`;
    const dir = getExportPath('articoli', programma);
    const filepath = path.join(dir, filename);

    fs.writeFileSync(filepath, csv, 'utf8');
    await logExport(`articoli_${programma}`, filepath, result.rowCount, 'ok', null, req.user.id);

    res.json({ success: true, message: `${result.rowCount} articoli esportati`, filename, filepath, records_count: result.rowCount });
  } catch (error) {
    console.error('[GET /goldok/export/articoli]', error.message);
    await logExport(`articoli_${programma}`, null, 0, 'error', error.message, req.user.id);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// EXPORT CLIENTI
// ============================================================
router.get('/export/clienti', authenticate, isAdmin, async (req, res) => {
  const programma = req.query.programma === 'gold' ? 'gold' : 'goldok';
  try {
    const result = await pool.query(`
      SELECT c.company_name, c.vat_number, c.email, c.phone, c.address, c.city,
             c.postal_code, c.province, r.name AS role_name, c.default_discount
      FROM clients c
      LEFT JOIN client_roles r ON r.id = c.role_id
      WHERE c.is_active = TRUE
      ORDER BY c.company_name
    `);

    const columns = [
      { key: 'company_name', label: 'RAGIONE_SOCIALE' }, { key: 'vat_number', label: 'PARTITA_IVA' },
      { key: 'email', label: 'EMAIL' }, { key: 'phone', label: 'TELEFONO' },
      { key: 'address', label: 'INDIRIZZO' }, { key: 'city', label: 'CITTA' },
      { key: 'postal_code', label: 'CAP' }, { key: 'province', label: 'PROVINCIA' },
      { key: 'role_name', label: 'CATEGORIA' }, { key: 'default_discount', label: 'SCONTO' },
    ];

    const csv = generateCSV(result.rows, columns);
    const filename = `clienti_${timestamp()}.csv`;
    const dir = getExportPath('clienti', programma);
    const filepath = path.join(dir, filename);

    fs.writeFileSync(filepath, csv, 'utf8');
    await logExport(`clienti_${programma}`, filepath, result.rowCount, 'ok', null, req.user.id);

    res.json({ success: true, message: `${result.rowCount} clienti esportati`, filename, filepath, records_count: result.rowCount });
  } catch (error) {
    console.error('[GET /goldok/export/clienti]', error.message);
    await logExport(`clienti_${programma}`, null, 0, 'error', error.message, req.user.id);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// EXPORT FORNITORI
// ============================================================
router.get('/export/fornitori', authenticate, isAdmin, async (req, res) => {
  const programma = req.query.programma === 'gold' ? 'gold' : 'goldok';
  try {
    const result = await pool.query(`
      SELECT name, vat_number, fiscal_code, email, phone, address, city,
             postal_code, province, pec, sdi_code, margin_percent
      FROM suppliers
      ORDER BY name
    `);

    const columns = [
      { key: 'name', label: 'NOME' }, { key: 'vat_number', label: 'PARTITA_IVA' },
      { key: 'fiscal_code', label: 'CODICE_FISCALE' }, { key: 'email', label: 'EMAIL' },
      { key: 'phone', label: 'TELEFONO' }, { key: 'address', label: 'INDIRIZZO' },
      { key: 'city', label: 'CITTA' }, { key: 'postal_code', label: 'CAP' },
      { key: 'province', label: 'PROVINCIA' }, { key: 'pec', label: 'PEC' },
      { key: 'sdi_code', label: 'SDI' }, { key: 'margin_percent', label: 'MARGINE' },
    ];

    const csv = generateCSV(result.rows, columns);
    const filename = `fornitori_${timestamp()}.csv`;
    const dir = getExportPath('fornitori', programma);
    const filepath = path.join(dir, filename);

    fs.writeFileSync(filepath, csv, 'utf8');
    await logExport(`fornitori_${programma}`, filepath, result.rowCount, 'ok', null, req.user.id);

    res.json({ success: true, message: `${result.rowCount} fornitori esportati`, filename, filepath, records_count: result.rowCount });
  } catch (error) {
    console.error('[GET /goldok/export/fornitori]', error.message);
    await logExport(`fornitori_${programma}`, null, 0, 'error', error.message, req.user.id);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// EXPORT FATTURE VENDITA
// ============================================================
router.get('/export/fatture-vendita', authenticate, isAdmin, async (req, res) => {
  const programma = req.query.programma === 'gold' ? 'gold' : 'goldok';
  try {
    const result = await pool.query(`
      SELECT i.invoice_number, i.invoice_date, i.due_date, i.client_company,
             i.client_vat, i.client_address, i.subtotal_net, i.iva_amount,
             i.total_gross, i.payment_status, i.status
      FROM invoices i
      ORDER BY i.invoice_date DESC
    `);

    const columns = [
      { key: 'invoice_number', label: 'NUMERO' }, { key: 'invoice_date', label: 'DATA' },
      { key: 'due_date', label: 'SCADENZA' }, { key: 'client_company', label: 'CLIENTE' },
      { key: 'client_vat', label: 'PIVA_CLIENTE' }, { key: 'client_address', label: 'INDIRIZZO_CLIENTE' },
      { key: 'subtotal_net', label: 'IMPONIBILE' }, { key: 'iva_amount', label: 'IVA' },
      { key: 'total_gross', label: 'TOTALE' }, { key: 'payment_status', label: 'STATO_PAGAMENTO' },
      { key: 'status', label: 'STATO' },
    ];

    const csv = generateCSV(result.rows, columns);
    const filename = `fatture_vendita_${timestamp()}.csv`;
    const dir = getExportPath('fatture-vendita', programma);
    const filepath = path.join(dir, filename);

    fs.writeFileSync(filepath, csv, 'utf8');
    await logExport(`fatture_vendita_${programma}`, filepath, result.rowCount, 'ok', null, req.user.id);

    res.json({ success: true, message: `${result.rowCount} fatture vendita esportate`, filename, filepath, records_count: result.rowCount });
  } catch (error) {
    console.error('[GET /goldok/export/fatture-vendita]', error.message);
    await logExport(`fatture_vendita_${programma}`, null, 0, 'error', error.message, req.user.id);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// EXPORT FATTURE ACQUISTO
// ============================================================
router.get('/export/fatture-acquisto', authenticate, isAdmin, async (req, res) => {
  const programma = req.query.programma === 'gold' ? 'gold' : 'goldok';
  try {
    const result = await pool.query(`
      SELECT pi.invoice_number, pi.invoice_date, pi.due_date, pi.supplier_name,
             pi.supplier_vat, pi.supplier_address, pi.subtotal_net, pi.iva_amount,
             pi.total_gross, pi.payment_status, pi.status
      FROM purchase_invoices pi
      ORDER BY pi.invoice_date DESC
    `);

    const columns = [
      { key: 'invoice_number', label: 'NUMERO' }, { key: 'invoice_date', label: 'DATA' },
      { key: 'due_date', label: 'SCADENZA' }, { key: 'supplier_name', label: 'FORNITORE' },
      { key: 'supplier_vat', label: 'PIVA_FORNITORE' }, { key: 'supplier_address', label: 'INDIRIZZO_FORNITORE' },
      { key: 'subtotal_net', label: 'IMPONIBILE' }, { key: 'iva_amount', label: 'IVA' },
      { key: 'total_gross', label: 'TOTALE' }, { key: 'payment_status', label: 'STATO_PAGAMENTO' },
      { key: 'status', label: 'STATO' },
    ];

    const csv = generateCSV(result.rows, columns);
    const filename = `fatture_acquisto_${timestamp()}.csv`;
    const dir = getExportPath('fatture-acquisto', programma);
    const filepath = path.join(dir, filename);

    fs.writeFileSync(filepath, csv, 'utf8');
    await logExport(`fatture_acquisto_${programma}`, filepath, result.rowCount, 'ok', null, req.user.id);

    res.json({ success: true, message: `${result.rowCount} fatture acquisto esportate`, filename, filepath, records_count: result.rowCount });
  } catch (error) {
    console.error('[GET /goldok/export/fatture-acquisto]', error.message);
    await logExport(`fatture_acquisto_${programma}`, null, 0, 'error', error.message, req.user.id);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// RICERCA FILE (Con filtro per tipo)
// ============================================================
router.get('/files', authenticate, isAdmin, async (req, res) => {
  try {
    const { search, data_inizio, data_fine, programma, tipo } = req.query;
    
    let query = `
      SELECT id, data_type, file_path, records_count, status, created_at
      FROM goldok_log
      WHERE 1=1
    `;
    const params = [];

    if (search) {
      params.push(`%${search}%`);
      query += ` AND file_path ILIKE $${params.length}`;
    }
    if (data_inizio) {
      params.push(data_inizio);
      query += ` AND created_at >= $${params.length}`;
    }
    if (data_fine) {
      params.push(data_fine);
      query += ` AND created_at <= $${params.length}`;
    }
    if (programma && programma !== 'all') {
       params.push(`%${programma}%`);
       query += ` AND data_type ILIKE $${params.length}`;
    }
    // Filtro per tipo specifico (articoli, clienti, ecc.)
    if (tipo && tipo !== 'all') {
       params.push(`%${tipo}%`);
       query += ` AND data_type ILIKE $${params.length}`;
    }

    query += ` ORDER BY created_at DESC LIMIT 100`;

    const result = await pool.query(query, params);
    res.json({ success: true, files: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================
// GET /api/goldok/export-dir
// ============================================================
router.get('/export-dir', authenticate, isAdmin, async (req, res) => {
  try {
    res.json({ success: true, export_dir: BASE_EXPORT_DIR });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;