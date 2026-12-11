// inspect-db.js — Ispezione schema DB per Filtri Avanzati
// Uso: node inspect-db.js
require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  // Adatta se il tuo server.js usa una config diversa
  host:     process.env.DB_HOST     || 'localhost',
  port:     process.env.DB_PORT     || 5432,
  user:     process.env.DB_USER     || 'postgres',
  password: process.env.DB_PASSWORD || 'postgres',
  database: process.env.DB_NAME     || 'catalogo',
});

const run = async () => {
  const client = await pool.connect();
  try {
    // 1) Tutte le tabelle
    console.log('\n=== 1) TABELLE ===');
    const tables = await client.query(`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema='public' ORDER BY table_name
    `);
    tables.rows.forEach(r => console.log(' -', r.table_name));

    // 2) Colonne di products, categories, product_variants
    console.log('\n=== 2) COLONNE products ===');
    const p = await client.query(`
      SELECT column_name, data_type, is_nullable
      FROM information_schema.columns
      WHERE table_schema='public' AND table_name='products'
      ORDER BY ordinal_position
    `);
    p.rows.forEach(r => console.log(` ${r.column_name} | ${r.data_type} | null=${r.is_nullable}`));

    console.log('\n=== 3) COLONNE categories ===');
    const c = await client.query(`
      SELECT column_name, data_type, is_nullable
      FROM information_schema.columns
      WHERE table_schema='public' AND table_name='categories'
      ORDER BY ordinal_position
    `);
    c.rows.forEach(r => console.log(` ${r.column_name} | ${r.data_type} | null=${r.is_nullable}`));

    console.log('\n=== 4) COLONNE product_variants ===');
    const v = await client.query(`
      SELECT column_name, data_type, is_nullable
      FROM information_schema.columns
      WHERE table_schema='public' AND table_name='product_variants'
      ORDER BY ordinal_position
    `);
    v.rows.forEach(r => console.log(` ${r.column_name} | ${r.data_type} | null=${r.is_nullable}`));

    // 5) Esistono tabelle brands / models?
    console.log('\n=== 5) RICERCA brands / models / marca / modello ===');
    const bm = await client.query(`
      SELECT table_name, column_name, data_type
      FROM information_schema.columns
      WHERE table_schema='public'
        AND (table_name ILIKE '%brand%' OR table_name ILIKE '%model%'
          OR column_name ILIKE '%brand%' OR column_name ILIKE '%model%'
          OR column_name ILIKE '%marca%' OR column_name ILIKE '%modello%')
      ORDER BY table_name, column_name
    `);
    if (bm.rows.length === 0) console.log(' (nessuna tabella/colonna brand/model trovata)');
    bm.rows.forEach(r => console.log(` ${r.table_name}.${r.column_name} (${r.data_type})`));

    // 6) Sample: 3 righe da products
    console.log('\n=== 6) SAMPLE 3 righe da products ===');
    const s = await client.query(`SELECT * FROM products LIMIT 3`);
    s.rows.forEach(r => console.log(JSON.stringify(r, null, 2)));

    // 7) Conteggio prodotti
    const cnt = await client.query(`SELECT COUNT(*) AS n FROM products`);
    console.log('\n=== 7) TOTALE prodotti:', cnt.rows[0].n, '===');

  } catch (err) {
    console.error('❌ Errore:', err.message);
  } finally {
    client.release();
    await pool.end();
  }
};

run();