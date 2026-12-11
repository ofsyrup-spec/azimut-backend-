const pool = require('./database');

(async () => {
  try {
    const r = await pool.query(`
      SELECT id, username, name, email, role
      FROM users
      WHERE name ILIKE '%mario%' OR name ILIKE '%rossi%' OR username ILIKE '%mario%'
      ORDER BY id
    `);
    console.log('=== Utenti trovati ===');
    console.table(r.rows);

    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();