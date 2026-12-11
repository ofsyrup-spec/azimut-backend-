// import-goldok.js
// Script di importazione dati da GoldOK/Maestro
// Uso: node import-goldok.js [--dry-run] [--tipo=articoli|clienti|fornitori|fatture-vendita|fatture-acquisto|righe-vendita|righe-acquisto|all]

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const pool = require('./database');

// ============================================================
// CONFIGURAZIONE
// ============================================================
const IMPORT_DIR = path.join(__dirname, 'import');
const CSV_DIR = path.join(IMPORT_DIR, 'csv');
const DBF_DIR = path.join(IMPORT_DIR, 'dbf');
const PROCESSED_DIR = path.join(IMPORT_DIR, 'processed');

const args = process.argv.slice(2);
const DRY_RUN = args.includes('--dry-run');
const TIPO_ARG = args.find((a) => a.startsWith('--tipo='));
const TIPO = TIPO_ARG ? TIPO_ARG.split('=')[1] : 'all';

// ============================================================
// HELPER: log
// ============================================================
const log = (...msg) => console.log(...msg);
const ok = (msg) => console.log('   ✅', msg);
const warn = (msg) => console.log('   ⚠️ ', msg);
const err = (msg) => console.log('   ❌', msg);

// ============================================================
// HELPER: leggi CSV (autodetect separatore)
// ============================================================
const parseCSV = (content) => {
  content = content.replace(/^\uFEFF/, '');
  const lines = content.split(/\r?\n/).filter((l) => l.trim());

  if (lines.length === 0) return [];

  const sep = lines[0].includes(';') ? ';' : ',';

  const parseLine = (line) => {
    const result = [];
    let current = '';
    let inQuote = false;

    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuote && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuote = !inQuote;
        }
      } else if (ch === sep && !inQuote) {
        result.push(current);
        current = '';
      } else {
        current += ch;
      }
    }
    result.push(current);
    return result.map((v) => v.trim());
  };

  const headers = parseLine(lines[0]).map((h) => h.toUpperCase().trim());
  const rows = [];

  for (let i = 1; i < lines.length; i++) {
    const values = parseLine(lines[i]);
    const row = {};
    headers.forEach((h, idx) => {
      row[h] = values[idx] ?? '';
    });
    rows.push(row);
  }

  return rows;
};

// ============================================================
// HELPER: leggi file CSV da cartella
// ============================================================
const leggiCSV = (nomeFile) => {
  const fullPath = path.join(CSV_DIR, nomeFile);
  if (!fs.existsSync(fullPath)) return null;
  const content = fs.readFileSync(fullPath, 'utf8');
  return parseCSV(content);
};

// ============================================================
// HELPER: parse numero (gestisce virgola e punto)
// ============================================================
const toNum = (val) => {
  if (!val) return null;
  const s = String(val).replace(/\./g, '').replace(',', '.');
  const n = parseFloat(s);
  return isNaN(n) ? null : n;
};

// ============================================================
// HELPER: parse data (formati vari)
// ============================================================
const toDate = (val) => {
  if (!val) return null;
  const s = String(val).trim();

  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.substring(0, 10);

  const m = s.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})/);
  if (m) {
    let [, g, me, a] = m;
    if (a.length === 2) a = '20' + a;
    return `${a.padStart(4, '0')}-${me.padStart(2, '0')}-${g.padStart(2, '0')}`;
  }

  return null;
};

// ============================================================
// IMPORT ARTICOLI
// ============================================================
const importArticoli = async () => {
  log('\n📦 IMPORT ARTICOLI');
  const rows = leggiCSV('articoli.csv');

  if (!rows) {
    warn('File articoli.csv non trovato in import/csv/ — salto');
    return { total: 0, ok: 0, skip: 0, error: 0 };
  }

  const stats = { total: rows.length, ok: 0, skip: 0, error: 0 };

  for (const row of rows) {
    const codice = row.CODICE || row.CODE;
    const nome = row.DESCRIZIONE || row.NOME || row.NAME;

    if (!codice || !nome) {
      stats.error++;
      err(`Riga senza codice/nome: ${JSON.stringify(row).substring(0, 80)}`);
      continue;
    }

    try {
      let categoryId = null;
      const catName = row.CATEGORIA || row.CATEGORY;
      if (catName) {
        const catRes = await pool.query('SELECT id FROM categories WHERE name = $1', [catName]);
        if (catRes.rows.length > 0) {
          categoryId = catRes.rows[0].id;
        } else if (!DRY_RUN) {
          const newCat = await pool.query(
            'INSERT INTO categories (name) VALUES ($1) RETURNING id',
            [catName]
          );
          categoryId = newCat.rows[0].id;
          ok(`Categoria creata: ${catName}`);
        }
      }

      const existing = await pool.query('SELECT id FROM products WHERE code = $1', [codice]);

      const basePrice = toNum(row.PREZZO_VENDITA || row.PREZZO) ?? 0;
      const supplierPrice = toNum(row.PREZZO_ACQUISTO) ?? null;
      const vatRate = toNum(row.IVA) ?? 22;
      const stock = toNum(row.GIACENZA) ?? 0;
      const unit = row.UM || 'pz';

      if (existing.rows.length > 0) {
        if (!DRY_RUN) {
          await pool.query(`
            UPDATE products SET
              name = $1, category_id = $2, brand = $3, model = $4,
              barcode = $5, unit = $6, base_price = $7, supplier_price = $8,
              vat_rate = $9,
              is_published = TRUE,
              needs_completion = FALSE
            WHERE code = $10
          `, [
            nome, categoryId, row.MARCA || null, row.MODELLO || null,
            row.BARCODE || null, unit, basePrice, supplierPrice, vatRate, codice,
          ]);
        }
        stats.ok++;
      } else {
        if (!DRY_RUN) {
          const newProd = await pool.query(`
            INSERT INTO products (
              code, name, category_id, brand, model, barcode, unit,
              base_price, supplier_price, vat_rate, is_active, is_published, needs_completion
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, TRUE, TRUE, FALSE)
            RETURNING id
          `, [
            codice, nome, categoryId, row.MARCA || null, row.MODELLO || null,
            row.BARCODE || null, unit, basePrice, supplierPrice, vatRate,
          ]);

          if (stock !== 0 && newProd.rows[0]) {
            await pool.query(`
              INSERT INTO inventory (product_id, quantity, updated_at)
              VALUES ($1, $2, NOW())
              ON CONFLICT (product_id) DO UPDATE SET quantity = $2, updated_at = NOW()
            `, [newProd.rows[0].id, stock]).catch(() => {
              return pool.query(
                'INSERT INTO inventory (product_id, quantity) VALUES ($1, $2)',
                [newProd.rows[0].id, stock]
              ).catch(() => {});
            });
          }
        }
        stats.ok++;
      }
    } catch (e) {
      stats.error++;
      err(`Errore su ${codice}: ${e.message}`);
    }
  }

  log(`   Totali: ${stats.total} | Importati: ${stats.ok} | Errori: ${stats.error}`);
  return stats;
};

// ============================================================
// IMPORT CLIENTI
// ============================================================
const importClienti = async () => {
  log('\n👥 IMPORT CLIENTI');
  const rows = leggiCSV('clienti.csv');

  if (!rows) {
    warn('File clienti.csv non trovato — salto');
    return { total: 0, ok: 0, skip: 0, error: 0 };
  }

  const stats = { total: rows.length, ok: 0, skip: 0, error: 0 };

  for (const row of rows) {
    const ragione = row.RAGIONE_SOCIALE || row.NOME || row.CLIENTE;
    if (!ragione) {
      stats.error++;
      continue;
    }

    try {
      const existing = await pool.query(
        'SELECT id FROM clients WHERE company_name = $1',
        [ragione]
      );

      if (existing.rows.length > 0) {
        stats.skip++;
        continue;
      }

      if (!DRY_RUN) {
        await pool.query(`
          INSERT INTO clients (
            company_name, vat_number, email, phone, address,
            city, postal_code, province, is_active
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8, TRUE)
        `, [
          ragione,
          row.PARTITA_IVA || row.PIVA || null,
          row.EMAIL || null,
          row.TELEFONO || row.PHONE || null,
          row.INDIRIZZO || row.ADDRESS || null,
          row.CITTA || row.CITY || null,
          row.CAP || row.POSTAL_CODE || null,
          row.PROVINCIA || row.PROVINCE || null,
        ]);
      }
      stats.ok++;
    } catch (e) {
      stats.error++;
      err(`Errore su "${ragione}": ${e.message}`);
    }
  }

  log(`   Totali: ${stats.total} | Importati: ${stats.ok} | Saltati: ${stats.skip} | Errori: ${stats.error}`);
  return stats;
};

// ============================================================
// IMPORT FORNITORI
// ============================================================
const importFornitori = async () => {
  log('\n🏭 IMPORT FORNITORI');
  const rows = leggiCSV('fornitori.csv');

  if (!rows) {
    warn('File fornitori.csv non trovato — salto');
    return { total: 0, ok: 0, skip: 0, error: 0 };
  }

  const stats = { total: rows.length, ok: 0, skip: 0, error: 0 };

  for (const row of rows) {
    const nome = row.NOME || row.RAGIONE_SOCIALE || row.FORNITORE;
    if (!nome) {
      stats.error++;
      continue;
    }

    try {
      const existing = await pool.query(
        'SELECT id FROM suppliers WHERE name = $1',
        [nome]
      );

      if (existing.rows.length > 0) {
        stats.skip++;
        continue;
      }

      if (!DRY_RUN) {
        await pool.query(`
          INSERT INTO suppliers (
            name, vat_number, fiscal_code, email, phone,
            address, city, postal_code, province, pec, sdi_code
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        `, [
          nome,
          row.PARTITA_IVA || row.PIVA || null,
          row.CODICE_FISCALE || null,
          row.EMAIL || null,
          row.TELEFONO || null,
          row.INDIRIZZO || null,
          row.CITTA || null,
          row.CAP || null,
          row.PROVINCIA || null,
          row.PEC || null,
          row.SDI || row.CODICE_SDI || null,
        ]);
      }
      stats.ok++;
    } catch (e) {
      stats.error++;
      err(`Errore su "${nome}": ${e.message}`);
    }
  }

  log(`   Totali: ${stats.total} | Importati: ${stats.ok} | Saltati: ${stats.skip} | Errori: ${stats.error}`);
  return stats;
};

// ============================================================
// IMPORT FATTURE VENDITA (testata)
// ============================================================
const importFattureVendita = async () => {
  log('\n🧾 IMPORT FATTURE VENDITA');
  const rows = leggiCSV('fatture_vendita.csv');

  if (!rows) {
    warn('File fatture_vendita.csv non trovato — salto');
    return { total: 0, ok: 0, skip: 0, error: 0 };
  }

  const stats = { total: rows.length, ok: 0, skip: 0, error: 0 };

  for (const row of rows) {
    const numero = row.NUMERO || row.INVOICE_NUMBER;
    if (!numero) {
      stats.error++;
      continue;
    }

    try {
      const existing = await pool.query(
        'SELECT id FROM invoices WHERE invoice_number = $1',
        [numero]
      );

      if (existing.rows.length > 0) {
        stats.skip++;
        continue;
      }

      if (!DRY_RUN) {
        await pool.query(`
          INSERT INTO invoices (
            invoice_number, invoice_date, due_date,
            client_company, client_vat, client_address,
            subtotal_net, iva_amount, total_gross,
            payment_status, status
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        `, [
          numero,
          toDate(row.DATA || row.INVOICE_DATE),
          toDate(row.SCADENZA || row.DUE_DATE),
          row.CLIENTE || row.CLIENT_COMPANY || null,
          row.PIVA_CLIENTE || row.CLIENT_VAT || null,
          row.INDIRIZZO_CLIENTE || row.CLIENT_ADDRESS || null,
          toNum(row.IMPONIBILE || row.SUBTOTAL_NET) ?? 0,
          toNum(row.IVA || row.IVA_AMOUNT) ?? 0,
          toNum(row.TOTALE || row.TOTAL_GROSS) ?? 0,
          row.STATO_PAGAMENTO || 'non_pagata',
          row.STATO || 'emessa',
        ]);
      }
      stats.ok++;
    } catch (e) {
      stats.error++;
      err(`Errore su ${numero}: ${e.message}`);
    }
  }

  log(`   Totali: ${stats.total} | Importati: ${stats.ok} | Saltati: ${stats.skip} | Errori: ${stats.error}`);
  return stats;
};

// ============================================================
// IMPORT FATTURE ACQUISTO (testata)
// ============================================================
const importFattureAcquisto = async () => {
  log('\n📥 IMPORT FATTURE ACQUISTO');
  const rows = leggiCSV('fatture_acquisto.csv');

  if (!rows) {
    warn('File fatture_acquisto.csv non trovato — salto');
    return { total: 0, ok: 0, skip: 0, error: 0 };
  }

  const stats = { total: rows.length, ok: 0, skip: 0, error: 0 };

  for (const row of rows) {
    const numero = row.NUMERO || row.INVOICE_NUMBER;
    if (!numero) {
      stats.error++;
      continue;
    }

    try {
      const existing = await pool.query(
        'SELECT id FROM purchase_invoices WHERE invoice_number = $1',
        [numero]
      );

      if (existing.rows.length > 0) {
        stats.skip++;
        continue;
      }

      if (!DRY_RUN) {
        await pool.query(`
          INSERT INTO purchase_invoices (
            invoice_number, invoice_date, due_date,
            supplier_name, supplier_vat, supplier_address,
            subtotal_net, iva_amount, total_gross,
            payment_status, status
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        `, [
          numero,
          toDate(row.DATA || row.INVOICE_DATE),
          toDate(row.SCADENZA || row.DUE_DATE),
          row.FORNITORE || row.SUPPLIER_NAME || null,
          row.PIVA_FORNITORE || row.SUPPLIER_VAT || null,
          row.INDIRIZZO_FORNITORE || row.SUPPLIER_ADDRESS || null,
          toNum(row.IMPONIBILE || row.SUBTOTAL_NET) ?? 0,
          toNum(row.IVA || row.IVA_AMOUNT) ?? 0,
          toNum(row.TOTALE || row.TOTAL_GROSS) ?? 0,
          row.STATO_PAGAMENTO || 'non_pagata',
          row.STATO || 'ricevuta',
        ]);
      }
      stats.ok++;
    } catch (e) {
      stats.error++;
      err(`Errore su ${numero}: ${e.message}`);
    }
  }

  log(`   Totali: ${stats.total} | Importati: ${stats.ok} | Saltati: ${stats.skip} | Errori: ${stats.error}`);
  return stats;
};

// ============================================================
// IMPORT RIGHE FATTURE VENDITA
// ============================================================
const importRigheVendita = async () => {
  log('\n📋 IMPORT RIGHE FATTURE VENDITA');
  const rows = leggiCSV('fatture_vendita_righe.csv');

  if (!rows) {
    warn('File fatture_vendita_righe.csv non trovato — salto');
    return { total: 0, ok: 0, skip: 0, error: 0 };
  }

  const stats = { total: rows.length, ok: 0, skip: 0, error: 0 };

  // Cache fatture già cercate (per velocità)
  const fattureCache = {};

  for (const row of rows) {
    const numero = row.NUMERO || row.INVOICE_NUMBER;
    const codiceArt = row.CODICE || row.CODE || row.PRODUCT_CODE;

    if (!numero || !codiceArt) {
      stats.error++;
      err(`Riga senza NUMERO o CODICE: ${JSON.stringify(row).substring(0, 100)}`);
      continue;
    }

    try {
      // Trova fattura (con cache)
      let invoiceId = fattureCache[numero];
      if (!invoiceId) {
        const inv = await pool.query('SELECT id FROM invoices WHERE invoice_number = $1', [numero]);
        if (inv.rows.length === 0) {
          stats.error++;
          err(`Fattura non trovata: ${numero}`);
          continue;
        }
        invoiceId = inv.rows[0].id;
        fattureCache[numero] = invoiceId;
      }

      // Trova prodotto
      const prod = await pool.query('SELECT id, name FROM products WHERE code = $1', [codiceArt]);
      const productId = prod.rows[0]?.id || null;
      const productName = prod.rows[0]?.name || row.DESCRIZIONE || codiceArt;

      const qta = toNum(row.QUANTITA || row.QTY) ?? 1;
      const prezzo = toNum(row.PREZZO_UNITARIO || row.PREZZO) ?? 0;
      const iva = toNum(row.IVA) ?? 22;
      const scontoPerc = toNum(row.SCONTO) ?? 0;

      const totaleNetto = qta * prezzo * (1 - scontoPerc / 100);
      const totaleLordo = totaleNetto * (1 + iva / 100);
      const scontoImporto = qta * prezzo * (scontoPerc / 100);

      // Verifica se riga già importata (per invoice_id + product_code)
      const exists = await pool.query(
        'SELECT id FROM invoice_lines WHERE invoice_id = $1 AND product_code = $2',
        [invoiceId, codiceArt]
      );

      if (exists.rows.length > 0) {
        stats.skip++;
        continue;
      }

      if (!DRY_RUN) {
        await pool.query(`
          INSERT INTO invoice_lines (
            invoice_id, product_id, product_code, product_name,
            quantity, unit_net_price, unit_gross_price,
            discount_percent, discount_amount, vat_rate,
            total_net_line, total_gross_line
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
        `, [
          invoiceId, productId, codiceArt, productName,
          qta, prezzo, prezzo * (1 + iva / 100),
          scontoPerc, scontoImporto, iva,
          totaleNetto, totaleLordo,
        ]);
      }
      stats.ok++;
    } catch (e) {
      stats.error++;
      err(`Errore riga ${numero}/${codiceArt}: ${e.message}`);
    }
  }

  log(`   Totali: ${stats.total} | Importate: ${stats.ok} | Saltate: ${stats.skip} | Errori: ${stats.error}`);
  return stats;
};

// ============================================================
// IMPORT RIGHE FATTURE ACQUISTO
// ============================================================
const importRigheAcquisto = async () => {
  log('\n📋 IMPORT RIGHE FATTURE ACQUISTO');
  const rows = leggiCSV('fatture_acquisto_righe.csv');

  if (!rows) {
    warn('File fatture_acquisto_righe.csv non trovato — salto');
    return { total: 0, ok: 0, skip: 0, error: 0 };
  }

  const stats = { total: rows.length, ok: 0, skip: 0, error: 0 };
  const fattureCache = {};

  for (const row of rows) {
    const numero = row.NUMERO || row.INVOICE_NUMBER;
    const codiceArt = row.CODICE || row.CODE || row.PRODUCT_CODE;

    if (!numero || !codiceArt) {
      stats.error++;
      err(`Riga senza NUMERO o CODICE: ${JSON.stringify(row).substring(0, 100)}`);
      continue;
    }

    try {
      let invoiceId = fattureCache[numero];
      if (!invoiceId) {
        const inv = await pool.query('SELECT id FROM purchase_invoices WHERE invoice_number = $1', [numero]);
        if (inv.rows.length === 0) {
          stats.error++;
          err(`Fattura acquisto non trovata: ${numero}`);
          continue;
        }
        invoiceId = inv.rows[0].id;
        fattureCache[numero] = invoiceId;
      }

      const prod = await pool.query('SELECT id, name FROM products WHERE code = $1', [codiceArt]);
      const productId = prod.rows[0]?.id || null;
      const productName = prod.rows[0]?.name || row.DESCRIZIONE || codiceArt;

      const qta = toNum(row.QUANTITA || row.QTY) ?? 1;
      const prezzo = toNum(row.PREZZO_UNITARIO || row.PREZZO) ?? 0;
      const iva = toNum(row.IVA) ?? 22;
      const scontoPerc = toNum(row.SCONTO) ?? 0;

      const totaleNetto = qta * prezzo * (1 - scontoPerc / 100);
      const totaleLordo = totaleNetto * (1 + iva / 100);

      const exists = await pool.query(
        'SELECT id FROM purchase_invoice_lines WHERE invoice_id = $1 AND product_code = $2',
        [invoiceId, codiceArt]
      );

      if (exists.rows.length > 0) {
        stats.skip++;
        continue;
      }

      if (!DRY_RUN) {
        await pool.query(`
          INSERT INTO purchase_invoice_lines (
            invoice_id, product_id, product_code, product_name,
            quantity, unit_net_price, discount_percent, vat_rate,
            total_net_line, total_gross_line, loaded_to_inventory
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, FALSE)
        `, [
          invoiceId, productId, codiceArt, productName,
          qta, prezzo, scontoPerc, iva,
          totaleNetto, totaleLordo,
        ]);
      }
      stats.ok++;
    } catch (e) {
      stats.error++;
      err(`Errore riga ${numero}/${codiceArt}: ${e.message}`);
    }
  }

  log(`   Totali: ${stats.total} | Importate: ${stats.ok} | Saltate: ${stats.skip} | Errori: ${stats.error}`);
  return stats;
};

// ============================================================
// MAIN
// ============================================================
(async () => {
  try {
    if (!fs.existsSync(CSV_DIR)) fs.mkdirSync(CSV_DIR, { recursive: true });
    if (!fs.existsSync(DBF_DIR)) fs.mkdirSync(DBF_DIR, { recursive: true });
    if (!fs.existsSync(PROCESSED_DIR)) fs.mkdirSync(PROCESSED_DIR, { recursive: true });

    log('');
    log('═══════════════════════════════════════════════');
    log('   IMPORT GOLDOK/MESTRO → CATALOGO RICAMBI');
    log('═══════════════════════════════════════════════');
    log(`Modalità: ${DRY_RUN ? '🔍 DRY-RUN (nessuna scrittura sul DB)' : '✍️  IMPORT REALE'}`);
    log(`Tipo:     ${TIPO}`);
    log(`Cartella: ${CSV_DIR}`);
    log('');

    const files = fs.readdirSync(CSV_DIR).filter((f) => f.endsWith('.csv'));
    if (files.length === 0) {
      log('❌ Nessun file CSV trovato in:');
      log(`   ${CSV_DIR}`);
      log('');
      log('📝 Come procedere:');
      log('   1. Esporta i dati da GoldOK in formato CSV');
      log('   2. Copia i file in import/csv/ con questi nomi:');
      log('      - articoli.csv');
      log('      - clienti.csv');
      log('      - fornitori.csv');
      log('      - fatture_vendita.csv');
      log('      - fatture_acquisto.csv');
      log('      - fatture_vendita_righe.csv');
      log('      - fatture_acquisto_righe.csv');
      log('   3. Rilancia lo script');
      log('');
      process.exit(0);
    }

    log(`📂 File CSV trovati: ${files.join(', ')}`);
    log('');

    const stats = {};

    if (TIPO === 'all' || TIPO === 'articoli') stats.articoli = await importArticoli();
    if (TIPO === 'all' || TIPO === 'clienti') stats.clienti = await importClienti();
    if (TIPO === 'all' || TIPO === 'fornitori') stats.fornitori = await importFornitori();
    if (TIPO === 'all' || TIPO === 'fatture-vendita') stats.fattureVendita = await importFattureVendita();
    if (TIPO === 'all' || TIPO === 'fatture-acquisto') stats.fattureAcquisto = await importFattureAcquisto();
    if (TIPO === 'all' || TIPO === 'righe-vendita') stats.righeVendita = await importRigheVendita();
    if (TIPO === 'all' || TIPO === 'righe-acquisto') stats.righeAcquisto = await importRigheAcquisto();

    log('');
    log('═══════════════════════════════════════════════');
    log('   📊 REPORT FINALE');
    log('═══════════════════════════════════════════════');
    for (const [tipo, s] of Object.entries(stats)) {
      if (!s) continue;
      log(`   ${tipo.padEnd(20)} OK:${String(s.ok).padStart(5)}  Skip:${String(s.skip).padStart(5)}  Err:${String(s.error).padStart(5)}`);
    }
    log('═══════════════════════════════════════════════');

    if (DRY_RUN) {
      log('');
      log('🔍 Questa era una DRY-RUN. Nessun dato è stato scritto.');
      log('   Per importare davvero, rimuovi --dry-run');
    }

    process.exit(0);
  } catch (e) {
    console.error('\n❌ ERRORE FATALE:', e.message);
    console.error(e.stack);
    process.exit(1);
  }
})();