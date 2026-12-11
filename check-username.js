const pool = require('./database');
(async () => {
  try {
    const cols = await pool.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_name = 'users' ORDER BY ordinal_position
    `);
    console.log('Colonne users:');
    cols.rows.forEach(c => console.log(' -', c.column_name));

    const data = await pool.query('SELECT id, email, username, role FROM users ORDER BY id');
    console.log('\nUtenti:');
    console.table(data.rows);
    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();