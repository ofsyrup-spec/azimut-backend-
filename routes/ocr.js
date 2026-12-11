// routes/ocr.js
const express = require('express');
const router = express.Router();
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const pool = require('../database');
const { authenticate, isAdmin } = require('../middleware/auth');

const upload = multer({ dest: 'C:/uploads/temp/' });
const PYTHON_SCRIPT = 'C:\\wwwroot\\catalogo-backend\\ocr_script.py';

// Dizionario di "ripulitura" dei nomi OCR noti (estendibile)
const NAME_CLEANUPS = [
  { from: 'OLIOIPSINTIAX', to: 'OLIO IPS SINITAX ' },
  { from: 'POMELLOLAMPAGEAR', to: 'POMELLO LAMPADA GEAR ' },
];

function cleanName(raw) {
  if (!raw) return '';
  let out = String(raw);
  for (const rule of NAME_CLEANUPS) {
    out = out.replace(new RegExp(rule.from, 'gi'), rule.to);
  }
  // Aggiunge spazio tra lettere e numeri se manca (es. GEAR1 -> GEAR 1)
  out = out.replace(/([A-Za-z])(\d)/g, '$1 $2');
  return out.trim().replace(/\s+/g, ' ');
}

function normalize(s) {
  if (!s) return '';
  return String(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

async function findExistingProduct(client, ocrName) {
  const norm = normalize(ocrName);
  if (!norm) return null;
  // confronto normalizzato lato DB per evitare problemi di maiuscole/spazi
  const result = await client.query(`
    SELECT id, code, name, supplier_code, supplier_price
    FROM products
    WHERE UPPER(REGEXP_REPLACE(code, '[^A-Za-z0-9]', '', 'g')) = $1
       OR UPPER(REGEXP_REPLACE(COALESCE(supplier_code,''), '[^A-Za-z0-9]', '', 'g')) = $1
       OR UPPER(REGEXP_REPLACE(name, '[^A-Za-z0-9]', '', 'g')) = $1
    LIMIT 1
  `, [norm]);
  return result.rows[0] || null;
}

async function generateOcrCode(client) {
  const year = new Date().getFullYear();
  // conta quanti codici OCR-YYYY- esistono già
  const r = await client.query(
    `SELECT code FROM products WHERE code LIKE $1 ORDER BY code DESC LIMIT 1`,
    [`OCR-${year}-%`]
  );
  let next = 1;
  if (r.rows.length > 0) {
    const m = r.rows[0].code.match(/OCR-\d{4}-(\d+)/);
    if (m) next = parseInt(m[1], 10) + 1;
  }
  return `OCR-${year}-${String(next).padStart(4, '0')}`;
}

router.post('/scan-invoice', authenticate, isAdmin, upload.single('image'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ success: false, message: 'Nessuna immagine caricata' });
  }

  const imagePath = req.file.path;
  console.log('Esecuzione OCR (Python) su:', imagePath);

  const pythonProcess = spawn(
    'C:\\Users\\Utente\\AppData\\Local\\Programs\\Python\\Python312\\python.exe',
    [PYTHON_SCRIPT, imagePath]
  );

  let stdoutData = '';
  let stderrData = '';
  pythonProcess.stdout.on('data', (d) => { stdoutData += d.toString(); });
  pythonProcess.stderr.on('data', (d) => { stderrData += d.toString(); });

  pythonProcess.on('close', async (code) => {
    if (fs.existsSync(imagePath)) fs.unlinkSync(imagePath);

    if (code !== 0) {
      console.error('[OCR PYTHON ERROR]', stderrData);
      return res.status(500).json({ success: false, error: stderrData || 'Errore nello script Python' });
    }

    let parsed;
    try {
      parsed = JSON.parse(stdoutData);
    } catch (e) {
      console.error('[OCR PARSE ERROR]', e, stdoutData);
      return res.status(500).json({ success: false, error: 'Risposta Python non valida' });
    }

    if (parsed.error) {
      return res.status(500).json({ success: false, error: parsed.error });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Trova supplier_id se possibile (per ora semplice match sul nome)
      let supplierId = null;
      const supplierName = parsed.supplier_name || '';
      if (supplierName) {
        const s = await client.query(
          `SELECT id FROM suppliers WHERE UPPER(REGEXP_REPLACE(name,'[^A-Za-z0-9]','','g')) LIKE $1 LIMIT 1`,
          [`%${normalize(supplierName).slice(0, 8)}%`]
        );
        if (s.rows[0]) supplierId = s.rows[0].id;
      }

      const summary = { created: 0, updated: 0, lines: [] };

      for (const line of parsed.lines || []) {
        const ocrName = line.product_name || '';
        const qty = parseFloat(line.quantity) || 0;
        const price = parseFloat(line.unit_net_price) || 0;
        const vat = parseFloat(line.vat_rate) || 22;

        if (!ocrName) continue;

        const existing = await findExistingProduct(client, ocrName);

        if (existing) {
          // aggiorna solo supplier_price (prezzo più recente dal fornitore)
          await client.query(
            `UPDATE products SET supplier_price = $1, updated_at = NOW() WHERE id = $2`,
            [price, existing.id]
          );
          summary.updated += 1;
          summary.lines.push({
            action: 'updated',
            product_id: existing.id,
            code: existing.code,
            name: existing.name,
            quantity: qty,
            unit_net_price: price,
            vat_rate: vat,
          });
        } else {
          const newCode = await generateOcrCode(client);
          const cleanNm = cleanName(ocrName);
          
          // ✅ PULIZIA: Cerchiamo il codice fornitore. Se non c'è, lo lasciamo vuoto/null
          // (In questo modo la prossima scansione cercherà per nome e non troverà falsi codici)
          let rawSupplierCode = null;
          if (line.supplier_code && typeof line.supplier_code === 'string' && line.supplier_code.trim().length > 0) {
            rawSupplierCode = line.supplier_code.trim();
          } else if (line.product_code && typeof line.product_code === 'string' && line.product_code.trim().length > 0) {
            rawSupplierCode = line.product_code.trim();
          } else if (line.code && typeof line.code === 'string' && line.code.trim().length > 0) {
            rawSupplierCode = line.code.trim();
          }

          const insertRes = await client.query(`
            INSERT INTO products
              (code, supplier_code, name, supplier_price, base_price, vat_rate,
               supplier_id, is_published, is_active, created_at, updated_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, false, true, NOW(), NOW())
            RETURNING id, code, name
          `, [
            newCode,
            rawSupplierCode ? rawSupplierCode.slice(0, 100) : null, // ✅ Salva il codice vero o NULL
            cleanNm.slice(0, 255),
            price,
            Math.round(price * 1.15 * 100) / 100, // base_price = supplier_price + 15%
            vat,
            supplierId,
          ]);
          const created = insertRes.rows[0];
          summary.created += 1;
          summary.lines.push({
            action: 'created',
            product_id: created.id,
            code: created.code,
            name: created.name,
            quantity: qty,
            unit_net_price: price,
            vat_rate: vat,
          });
        }
      }

      await client.query('COMMIT');

      res.json({
        success: true,
        data: {
          invoice_date: parsed.invoice_date,
          supplier_name: parsed.supplier_name,
          supplier_id: supplierId,
          lines: summary.lines,
        },
        summary: {
          created: summary.created,
          updated: summary.updated,
        },
      });
    } catch (err) {
      await client.query('ROLLBACK');
      console.error('[OCR DB ERROR]', err);
      res.status(500).json({ success: false, error: err.message });
    } finally {
      client.release();
    }
  });
});

module.exports = router;