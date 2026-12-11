const pool = require('./database');
(async () => {
  const r = await pool.query(`
    SELECT id, name, category_id FROM products
    WHERE is_active = TRUE AND deleted_at IS NULL
    ORDER BY id
  `);
  console.log('=== PRODOTTI + CATEGORIA ===');
  console.table(r.rows);
  process.exit(0);
})();