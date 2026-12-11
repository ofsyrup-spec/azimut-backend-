const pool = require('./database');
(async () => {
  const r = await pool.query(`
    SELECT id, ddt_number, recipient_address,
           destination_lat, destination_lng, destination_formatted, geocoded_at
    FROM ddt
    WHERE id IN (2, 3)
    ORDER BY id
  `);
  console.table(r.rows);
  process.exit(0);
})();