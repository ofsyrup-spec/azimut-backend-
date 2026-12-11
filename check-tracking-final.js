const pool = require('./database');

(async () => {
  try {
    console.log('=== DDT ===');
    const d = await pool.query(`
      SELECT id, ddt_number, status, current_lat, current_lng, last_position_at,
             delivery_started_at, delivery_completed_at
      FROM ddt WHERE id = 1
    `);
    console.table(d.rows);

    console.log('\n=== Posizioni tracking (ultime 5) ===');
    const t = await pool.query(`
      SELECT id, lat, lng, speed, recorded_at
      FROM delivery_tracking WHERE ddt_id = 1
      ORDER BY recorded_at DESC LIMIT 5
    `);
    console.table(t.rows);
    console.log(`Totale posizioni: ${t.rowCount >= 5 ? '5+' : t.rowCount}`);

    const count = await pool.query('SELECT COUNT(*) FROM delivery_tracking WHERE ddt_id = 1');
    console.log(`Totale posizioni in DB: ${count.rows[0].count}`);

    console.log('\n=== Eventi ===');
    const e = await pool.query(`
      SELECT id, event_type, note, created_at
      FROM delivery_events WHERE ddt_id = 1
      ORDER BY created_at DESC
    `);
    console.table(e.rows);

    process.exit(0);
  } catch (err) {
    console.error('ERRORE:', err.message);
    process.exit(1);
  }
})();
