const pool = require('./database');
(async () => {
  const total = await pool.query('SELECT COUNT(*) AS total FROM products WHERE deleted_at IS NULL');
  console.log('═══════════════════════════════════════');
  console.log('TOTALE articoli nel DB:', total.rows[0].total);
  console.log('═══════════════════════════════════════');

  console.log('\n=== Primi 5 per codice ===');
  const first = await pool.query(`
    SELECT code, name, base_price FROM products
    WHERE deleted_at IS NULL
    ORDER BY code ASC LIMIT 5
  `);
  console.table(first.rows);

  console.log('\n=== Ultimi 5 per codice ===');
  const last = await pool.query(`
    SELECT code, name, base_price FROM products
    WHERE deleted_at IS NULL
    ORDER BY code DESC LIMIT 5
  `);
  console.table(last.rows);

  console.log('\n=== Articoli con codice numerico > 4000 ===');
  const high = await pool.query(`
    SELECT code, name, base_price FROM products
    WHERE deleted_at IS NULL
      AND code ~ '^[0-9]+$'
      AND CAST(code AS INTEGER) > 4000
    ORDER BY CAST(code AS INTEGER) DESC
    LIMIT 10
  `);
  console.table(high.rows);

  console.log('\n=== Articoli il cui nome inizia per "BATTERIA" ===');
  const batteria = await pool.query(`
    SELECT code, name, base_price FROM products
    WHERE deleted_at IS NULL
      AND name ILIKE 'BATTERIA%'
    ORDER BY code
    LIMIT 10
  `);
  console.table(batteria.rows);

  process.exit(0);
})();