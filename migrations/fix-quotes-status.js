require('dotenv').config();
const pool = require('../database');
const run = async () => {
  try {
    console.log('▶ Fix vincolo quotes_status_check...');
    await pool.query(`ALTER TABLE quotes DROP CONSTRAINT IF EXISTS quotes_status_check`);
    await pool.query(`
      ALTER TABLE quotes ADD CONSTRAINT quotes_status_check
      CHECK (status IN (
        'bozza', 'richiesta', 'inviato', 'approvato', 'accettato',
        'convertito', 'fatturato', 'rifiutato', 'scaduto'
      ))
    `);
    console.log('✅ Vincolo aggiornato! Stati ammessi:');
    console.log('   bozza | richiesta | inviato | approvato | accettato | convertito | fatturato | rifiutato | scaduto');
  } catch (e) {
    console.error('❌ Errore:', e.message);
  } finally {
    await pool.end();
  }
};
run();
