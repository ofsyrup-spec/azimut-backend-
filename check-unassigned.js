const pool = require('./database');
(async () => {
  const r = await pool.query(`
    SELECT id, ddt_number, recipient_name, status, assigned_courier_id, courier
    FROM ddt
    WHERE deleted_at IS NULL
      AND status NOT IN ('consegnato', 'fallito')
    ORDER BY id DESC
  `);
  console.table(r.rows);
  process.exit(0);
})();