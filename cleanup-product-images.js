const pool = require('./database');
(async () => {
  try {
    await pool.query('DROP TABLE IF EXISTS product_images CASCADE');
    console.log('✅ Tabella product_images eliminata');
    process.exit(0);
  } catch (e) {
    console.error('❌ ERRORE:', e.message);
    process.exit(1);
  }
})();