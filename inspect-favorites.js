// inspect-favorites.js — Ispezione per sistema Preferiti
require('dotenv').config();
const pool = require('./database');

const showCols = async (table) => {
  console.log(`\n=== COLONNE ${table} ===`);
  try {
    const r = await pool.query(`
      SELECT column_name, data_type
      FROM information_schema.columns
      WHERE table_schema='public' AND table_name=$1
      ORDER BY ordinal_position
    `, [table]);
    r.rows.forEach(c => console.log(` ${c.column_name} | ${c.data_type}`));
  } catch (e) {
    console.log(` errore: ${e.message}`);
  }
};

const showSample = async (table, n = 2) => {
  console.log(`\n=== SAMPLE ${n} righe da ${table} ===`);
  try {
    const r = await pool.query(`SELECT * FROM ${table} ORDER BY id DESC LIMIT ${n}`);
    if (r.rowCount === 0) console.log(' (tabella vuota)');
    else r.rows.forEach(row => console.log(JSON.stringify(row, null, 2)));
  } catch (e) {
    console.log(` (tabella non trovata: ${e.message})`);
  }
};

const run = async () => {
  console.log('########## QUOTES ##########');
  await showCols('quotes');
  await showCols('quote_lines');
  await showSample('quotes');
  await showSample('quote_lines');

  console.log('\n########## INVOICES ##########');
  await showCols('invoices');
  await showCols('invoice_lines');
  await showSample('invoices');
  await showSample('invoice_lines');

  console.log('\n########## CONTEGGI ##########');
  for (const t of ['orders','order_lines','quotes','quote_lines','invoices','invoice_lines']) {
    try {
      const c = await pool.query(`SELECT COUNT(*)::int AS n FROM ${t}`);
      console.log(` ${t}: ${c.rows[0].n}`);
    } catch {
      console.log(` ${t}: (errore)`);
    }
  }

  await pool.end();
};

run();