const pool = require('./database');
(async () => {
  try {
    const r = await pool.query(`
      SELECT column_name, data_type
      FROM information_schema.columns
      WHERE table_name = 'settings'
      ORDER BY ordinal_position
    `);
    console.log('=== Colonne settings ===');
    console.table(r.rows);

    const data = await pool.query('SELECT * FROM settings LIMIT 20');
    console.log('\n=== Dati settings ===');
    console.table(data.rows);

    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();