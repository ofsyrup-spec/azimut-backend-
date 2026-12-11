const pool = require('./database');
(async () => {
  const r = await pool.query(`
    SELECT column_name FROM information_schema.columns
    WHERE table_name = 'cart_items'
    ORDER BY ordinal_position
  `);
  console.log('Colonne cart_items:');
  r.rows.forEach(x => console.log('  -', x.column_name));
  process.exit(0);
})();