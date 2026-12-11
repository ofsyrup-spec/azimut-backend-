const pool = require('./database');
(async () => {
  const r = await pool.query(`
    SELECT id, code, name FROM products WHERE id = 10
  `);
  console.table(r.rows);
  process.exit(0);
})();