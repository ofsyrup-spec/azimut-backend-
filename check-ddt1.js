const pool = require('./database');
(async () => {
  const r = await pool.query(`
    SELECT id, ddt_number, recipient_name, status,
           assigned_courier_id, courier, deleted_at
    FROM ddt
    WHERE id = 1
  `);
  console.table(r.rows);
  process.exit(0);
})();