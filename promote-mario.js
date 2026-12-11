const pool = require('./database');

(async () => {
  try {
    const r = await pool.query(`
      UPDATE users SET role = 'corriere'
      WHERE id = 12
      RETURNING id, username, name, role
    `);
    console.log('=== Utente aggiornato ===');
    console.table(r.rows);
    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();