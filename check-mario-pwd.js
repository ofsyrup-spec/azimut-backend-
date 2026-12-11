const pool = require('./database');
(async () => {
  const r = await pool.query(`
    SELECT id, username, name, role, password_plain, email
    FROM users WHERE username = 'mario'
  `);
  console.table(r.rows);
  process.exit(0);
})();