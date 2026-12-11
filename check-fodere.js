const pool = require('./database');
(async () => {
  console.log('=== Prodotti con "fodera" nel nome ===');
  const r1 = await pool.query(`
    SELECT id, code, name, is_published, is_active
    FROM products
    WHERE name ILIKE '%fodera%' AND deleted_at IS NULL
    LIMIT 10
  `);
  console.table(r1.rows);
  console.log('Totale:', r1.rowCount);

  console.log('\n=== Prodotti con "ANTERIORI" o "SCHIENALE" ===');
  const r2 = await pool.query(`
    SELECT id, code, name, is_published, is_active
    FROM products
    WHERE (name ILIKE '%anteriori%' OR name ILIKE '%schienale%')
      AND deleted_at IS NULL
    LIMIT 10
  `);
  console.table(r2.rows);
  console.log('Totale:', r2.rowCount);

  console.log('\n=== Totale prodotti pubblicati ===');
  const r3 = await pool.query(`
    SELECT COUNT(*) AS totale FROM products
    WHERE is_active = TRUE AND is_published = TRUE AND deleted_at IS NULL
  `);
  console.log(r3.rows[0]);

  console.log('\n=== Totale prodotti in assoluto ===');
  const r4 = await pool.query('SELECT COUNT(*) AS totale FROM products WHERE deleted_at IS NULL');
  console.log(r4.rows[0]);

  process.exit(0);
})();