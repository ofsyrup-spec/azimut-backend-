const pool = require('./database');

(async () => {
  try {
    const r = await pool.query(`
      SELECT id, ddt_number, ddt_date, recipient_name, recipient_address,
             status, courier, assigned_courier_id, created_at
      FROM ddt
      WHERE deleted_at IS NULL
      ORDER BY id DESC
      LIMIT 10
    `);
    console.log('=== Ultimi DDT ===');
    console.table(r.rows);
    console.log(`\nTotale visualizzati: ${r.rows.length}`);

    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();
