const pool = require('./database');

(async () => {
  try {
    // DDT attivi con posizione
    const ddt = await pool.query(`
      SELECT
        id, ddt_number, recipient_name, status,
        assigned_courier_id, courier,
        current_lat, current_lng, last_position_at
      FROM ddt
      WHERE deleted_at IS NULL
        AND status NOT IN ('consegnato', 'fallito')
      ORDER BY id DESC
    `);
    console.log('=== DDT ATTIVI ===');
    console.table(ddt.rows);

    // Posizioni recenti
    const pos = await pool.query(`
      SELECT ddt_id, lat, lng, recorded_at
      FROM delivery_tracking
      ORDER BY recorded_at DESC
      LIMIT 5
    `);
    console.log('\n=== ULTIME POSIZIONI ===');
    console.table(pos.rows);

    // Conteggio per DDT
    const count = await pool.query(`
      SELECT ddt_id, COUNT(*) AS total
      FROM delivery_tracking
      GROUP BY ddt_id
      ORDER BY ddt_id DESC
    `);
    console.log('\n=== POSIZIONI PER DDT ===');
    console.table(count.rows);

    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();