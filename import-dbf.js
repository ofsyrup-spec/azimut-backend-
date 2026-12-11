// import-dbf.js
// Importa i dati da GoldOK (file DBF) nel database Catalogo Ricambi
// Uso: node import-dbf.js [--dry-run] [--tipo=articoli|clienti|fornitori|categorie|fatture-vendita|fatture-acquisto|all]

const dbfModule = require('node-dbf');
const path = require('path');
const pool = require('./database');

const DBF_DIR = path.join(__dirname, 'import', 'dbf');

const args = process.argv.slice(2);
const DRY_RUN = args.includes('--dry-run');
const TIPO_ARG = args.find((a) => a.startsWith('--tipo='));
const TIPO = TIPO_ARG ? TIPO_ARG.split('=')[1] : 'all';

const log = (...m) => console.log(...m);
const ok = (m) => console.log('   ✅', m);
const warn = (m) => console.log('   ⚠️ ', m);
const err = (m) => console.log('   ❌', m);

// ============================================================
// Utility: leggi tutti i record da un file DBF
// ============================================================
const readDbf = (nomeFile) => {
  return new Promise((resolve, reject) => {
    const filePath = path.join(DBF_DIR, nomeFile);
    const Parser = dbfModule.default || dbfModule;
    const parser = new Parser(filePath);
    const records = [];

    parser.on('record', (r) => records.push(r));
    parser.on('end', () => resolve(records));
    parser.on('error', (e) => reject(e));
    parser.parse();
  });
};

// ============================================================
// Utility: parse numero
// ============================================================
const toNum = (val) => {
  if (val === null || val === undefined || val === '') return null;
  const n = parseFloat(val);
  return isNaN(n) ? null : n;
};

// ============================================================
// Utility: parse data (formato GG/MM/AAAA o AAAAMMGG)
// ============================================================
const toDate = (val) => {
  if (!val) return null;
  const s = String(val).trim();

  // Formato GG/MM/AAAA
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(s)) {
    const [g, m, a] = s.split('/');
    return `${a}-${m.padStart(2, '0')}-${g.padStart(2, '0')}`;
  }

  // Formato AAAAMMGG
  if (/^\d{8}$/.test(s)) {
    return `${s.substring(0, 4)}-${s.substring(4, 6)}-${s.substring(6, 8)}`;
  }

  return null;
};

// ============================================================
// IMPORT CATEGORIE (CATEGOR.DBF)
// ============================================================
const importCategorie = async () => {
  log('\n📂 IMPORT CATEGORIE');
  const rows = await readDbf('CATEGOR.DBF');
  const stats = { total: rows.length, ok: 0, skip: 0, error: 0 };

  for (const row of rows) {
    const nome = (row.NOME || '').trim();
    if (!nome) { stats.skip++; continue; }

    try {
      const existing = await pool.query('SELECT id FROM categories WHERE name = $1', [nome]);
      if (existing.rows.length > 0) {
        stats.skip++;
        continue;
      }

      if (!DRY_RUN) {
        await pool.query('INSERT INTO categories (name) VALUES ($1)', [nome]);
      }
      stats.ok++;
    } catch (e) {
      stats.error++;
      err(`Errore categoria "${nome}": ${e.message}`);
    }
  }

  log(`   Totali: ${stats.total} | Importate: ${stats.ok} | Saltate: ${stats.skip} | Errori: ${stats.error}`);
  return stats;
};

// ============================================================
// IMPORT FORNITORI (FORNITOR.DBF)
// ============================================================
const importFornitori = async () => {
  log('\n🏭 IMPORT FORNITORI');
  const rows = await readDbf('FORNITOR.DBF');
  const stats = { total: rows.length, ok: 0, skip: 0, error: 0 };

  for (const row of rows) {
    const nome = (row.NOME || '').trim();
    if (!nome) { stats.skip++; continue; }

    try {
      const existing = await pool.query('SELECT id FROM suppliers WHERE name = $1', [nome]);
      if (existing.rows.length > 0) {
        stats.skip++;
        continue;
      }

      if (!DRY_RUN) {
        await pool.query(`
          INSERT INTO suppliers (
            name, vat_number, fiscal_code, email, phone,
            address, city, postal_code, province
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
        `, [
          nome,
          (row.PIVACF || '').trim() || null,
          (row.CODFISC || '').trim() || null,
          (row.EMAIL || '').trim() || null,
          (row.TELEFONO || '').trim() || null,
          (row.ADDRESS || '').trim() || null,
          (row.CITTA || '').trim() || null,
          String(row.CAP || '').trim() || null,
          (row.PROV || '').trim() || null,
        ]);
      }
      stats.ok++;
    } catch (e) {
      stats.error++;
      err(`Errore fornitore "${nome}": ${e.message}`);
    }
  }

  log(`   Totali: ${stats.total} | Importati: ${stats.ok} | Saltati: ${stats.skip} | Errori: ${stats.error}`);
  return stats;
};

// ============================================================
// IMPORT CLIENTI (CLIENTI.DBF)
// ============================================================
const importClienti = async () => {
  log('\n👥 IMPORT CLIENTI');
  const rows = await readDbf('CLIENTI.DBF');
  const stats = { total: rows.length, ok: 0, skip: 0, error: 0 };

  for (const row of rows) {
    const nome = (row.NOME || '').trim();
    if (!nome) { stats.skip++; continue; }

    try {
      const existing = await pool.query('SELECT id FROM clients WHERE company_name = $1', [nome]);
      if (existing.rows.length > 0) {
        stats.skip++;
        continue;
      }

      if (!DRY_RUN) {
        await pool.query(`
          INSERT INTO clients (
            company_name, vat_number, fiscal_code, email, phone,
            address, city, postal_code, province, is_active
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, TRUE)
        `, [
          nome,
          (row.PIVACF || '').trim() || null,
          (row.CODFISC || '').trim() || null,
          (row.EMAIL || '').trim() || null,
          (row.TELEFONO || row.MOBILE || '').trim() || null,
          (row.ADDRESS || '').trim() || null,
          (row.CITTA || '').trim() || null,
          (row.CAP || '').trim() || null,
          (row.PROV || '').trim() || null,
        ]);
      }
      stats.ok++;
    } catch (e) {
      stats.error++;
      err(`Errore cliente "${nome}": ${e.message}`);
    }
  }

  log(`   Totali: ${stats.total} | Importati: ${stats.ok} | Saltati: ${stats.skip} | Errori: ${stats.error}`);
  return stats;
};

// ============================================================
// IMPORT ARTICOLI (ARTICOLI.DBF) — 3355 prodotti
// ============================================================
const importArticoli = async () => {
  log('\n📦 IMPORT ARTICOLI');
  const rows = await readDbf('ARTICOLI.DBF');
  const stats = { total: rows.length, ok: 0, skip: 0, error: 0 };

  // Cache categorie per velocizzare
  const catCache = {};
  const cats = await pool.query('SELECT id, name FROM categories');
  for (const c of cats.rows) catCache[c.name.toUpperCase()] = c.id;

  for (const row of rows) {
    const codice = (row.CODICE || '').toString().trim();
    const descrizione = (row.DESCRIZION || '').trim();

    if (!codice || !descrizione) {
      stats.skip++;
      continue;
    }

    try {
      // Cerca categoria
      const catName = (row.CATEGORIA || row.NUMCAT || '').toString().trim().toUpperCase();
      const categoryId = catCache[catName] || null;

      // Cerca articolo esistente
      const existing = await pool.query(
        'SELECT id FROM products WHERE code = $1',
        [codice]
      );

      const basePrice = toNum(row.PREZZO1) ?? 0;
      const supplierPrice = toNum(row.PREZZOACQ) ?? null;
      const vatRate = toNum(row.IVA) ?? 22;
      const stock = toNum(row.SCORTA) ?? 0;
      const unit = (row.MISURA || 'pz').trim();
      const barcode = (row.BARCODE || '').trim() || null;
      const brand = (row.FORNITORE || '').trim() || null;
      const model = (row.CODEDUE || '').trim() || null;

      if (existing.rows.length > 0) {
        // Aggiorna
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
            descrizione, categoryId, brand, model,
            barcode, unit, basePrice, supplierPrice, vatRate, codice,
          ]);
        }
        stats.ok++;
      } else {
        // Inserisci
        if (!DRY_RUN) {
          const newProd = await pool.query(`
            INSERT INTO products (
              code, name, category_id, brand, model, barcode, unit,
              base_price, supplier_price, vat_rate,
              is_active, is_published, needs_completion
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, TRUE, TRUE, FALSE)
            RETURNING id
          `, [
            codice, descrizione, categoryId, brand, model,
            barcode, unit, basePrice, supplierPrice, vatRate,
          ]);

          // Giacenza iniziale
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
      if (stats.error <= 5) {
        err(`Errore articolo "${codice}": ${e.message}`);
      }
    }
  }

  log(`   Totali: ${stats.total} | Importati: ${stats.ok} | Saltati: ${stats.skip} | Errori: ${stats.error}`);
  return stats;
};

// ============================================================
// IMPORT FATTURE VENDITA (VENDITE.DBF)
// ============================================================
const importFattureVendita = async () => {
  log('\n🧾 IMPORT FATTURE VENDITA');
  const rows = await readDbf('VENDITE.DBF');
  const stats = { total: rows.length, ok: 0, skip: 0, error: 0 };

  for (const row of rows) {
    const numFatt = (row.NUMFAT || '').toString().trim();
    const dataFat = toDate(row.DATAFAT);

    if (!numFatt || !dataFat) {
      stats.skip++;
      continue;
    }

    // Costruisci numero fattura leggibile
    const numAnno = row.NUMANNO || new Date(dataFat).getFullYear();
    const invoiceNumber = `${numAnno}/${numFatt.padStart(4, '0')}`;

    try {
      const existing = await pool.query(
        'SELECT id FROM invoices WHERE invoice_number = $1',
        [invoiceNumber]
      );

      if (existing.rows.length > 0) {
        stats.skip++;
        continue;
      }

      if (!DRY_RUN) {
        // Cerca cliente esistente per collegamento
        const clienteNome = (row.CLIENTE || '').trim();
        const cliente = clienteNome
          ? await pool.query('SELECT id FROM clients WHERE company_name = $1', [clienteNome])
          : { rows: [] };
        const clientId = cliente.rows[0]?.id || null;

        await pool.query(`
          INSERT INTO invoices (
            invoice_number, invoice_date, due_date,
            client_id, client_company, client_vat, client_address,
            subtotal_net, iva_amount, total_gross,
            payment_status, status
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
        `, [
          invoiceNumber,
          dataFat,
          toDate(row.DATASCA1),
          clientId,
          clienteNome || null,
          (row.PIVACF || '').trim() || null,
          (row.INDIRIZZO || '').trim() || null,
          toNum(row.IMPONIBILE) ?? 0,
          toNum(row.IMPOSTA) ?? 0,
          toNum(row.TOTALE) ?? 0,
          row.PAGATO ? 'pagata' : 'non_pagata',
          'emessa',
        ]);
      }
      stats.ok++;
    } catch (e) {
      stats.error++;
      if (stats.error <= 5) {
        err(`Errore fattura ${invoiceNumber}: ${e.message}`);
      }
    }
  }

  log(`   Totali: ${stats.total} | Importate: ${stats.ok} | Saltate: ${stats.skip} | Errori: ${stats.error}`);
  return stats;
};

// ============================================================
// IMPORT FATTURE ACQUISTO (ACQUISTI.DBF)
// ============================================================
const importFattureAcquisto = async () => {
  log('\n📥 IMPORT FATTURE ACQUISTO');
  const rows = await readDbf('ACQUISTI.DBF');
  const stats = { total: rows.length, ok: 0, skip: 0, error: 0 };

  for (const row of rows) {
    const numFatt = (row.NUMFAT || '').toString().trim();
    const dataFat = toDate(row.DATAFAT);

    if (!numFatt || !dataFat) {
      stats.skip++;
      continue;
    }

    const numAnno = new Date(dataFat).getFullYear();
    const invoiceNumber = `F-${numAnno}/${numFatt.padStart(4, '0')}`;

    try {
      const existing = await pool.query(
        'SELECT id FROM purchase_invoices WHERE invoice_number = $1',
        [invoiceNumber]
      );

      if (existing.rows.length > 0) {
        stats.skip++;
        continue;
      }

      if (!DRY_RUN) {
        const fornitoreNome = (row.FORNITORE || '').trim();
        const fornitore = fornitoreNome
          ? await pool.query('SELECT id FROM suppliers WHERE name = $1', [fornitoreNome])
          : { rows: [] };
        const supplierId = fornitore.rows[0]?.id || null;

        await pool.query(`
          INSERT INTO purchase_invoices (
            invoice_number, invoice_date, due_date,
            supplier_id, supplier_name, supplier_vat, supplier_address,
            subtotal_net, iva_amount, total_gross,
            payment_status, status
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
        `, [
          invoiceNumber,
          dataFat,
          toDate(row.DATASCA1),
          supplierId,
          fornitoreNome || null,
          (row.PIVACF || '').trim() || null,
          (row.INDIRIZZO || '').trim() || null,
          toNum(row.IMPONIBILE) ?? 0,
          toNum(row.IMPOSTA) ?? 0,
          toNum(row.TOTALE) ?? 0,
          row.PAGATO ? 'pagata' : 'non_pagata',
          'ricevuta',
        ]);
      }
      stats.ok++;
    } catch (e) {
      stats.error++;
      if (stats.error <= 5) {
        err(`Errore fattura acquisto ${invoiceNumber}: ${e.message}`);
      }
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
    log('');
    log('═══════════════════════════════════════════════');
    log('   IMPORT GOLDOK (DBF) → CATALOGO RICAMBI');
    log('═══════════════════════════════════════════════');
    log(`Modalità: ${DRY_RUN ? '🔍 DRY-RUN (nessuna scrittura sul DB)' : '✍️  IMPORT REALE'}`);
    log(`Tipo:     ${TIPO}`);
    log(`Cartella: ${DBF_DIR}`);
    log('');

    const stats = {};

    if (TIPO === 'all' || TIPO === 'categorie') stats.categorie = await importCategorie();
    if (TIPO === 'all' || TIPO === 'fornitori') stats.fornitori = await importFornitori();
    if (TIPO === 'all' || TIPO === 'clienti') stats.clienti = await importClienti();
    if (TIPO === 'all' || TIPO === 'articoli') stats.articoli = await importArticoli();
    if (TIPO === 'all' || TIPO === 'fatture-vendita') stats.fattureVendita = await importFattureVendita();
    if (TIPO === 'all' || TIPO === 'fatture-acquisto') stats.fattureAcquisto = await importFattureAcquisto();

    log('');
    log('═══════════════════════════════════════════════');
    log('   📊 REPORT FINALE');
    log('═══════════════════════════════════════════════');
    for (const [tipo, s] of Object.entries(stats)) {
      if (!s) continue;
      log(`   ${tipo.padEnd(18)} OK:${String(s.ok).padStart(5)}  Skip:${String(s.skip).padStart(5)}  Err:${String(s.error).padStart(5)}`);
    }
    log('═══════════════════════════════════════════════');

    if (DRY_RUN) {
      log('\n🔍 Questa era una DRY-RUN. Nessun dato è stato scritto.');
    }

    process.exit(0);
  } catch (e) {
    console.error('\n❌ ERRORE FATALE:', e.message);
    console.error(e.stack);
    process.exit(1);
  }
})();