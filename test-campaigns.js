const pool = require('./database');

(async () => {
  try {
    const r = await pool.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_name = 'campaigns' AND column_name = 'deleted_at'
    `);
    if (r.rowCount > 0) {
      console.log('OK - deleted_at ESISTE');
    } else {
      console.log('MANCA - deleted_at NON esiste, lo aggiungo...');
      await pool.query('ALTER TABLE campaigns ADD COLUMN deleted_at TIMESTAMP');
      console.log('FATTO - deleted_at aggiunto');
    }
    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();