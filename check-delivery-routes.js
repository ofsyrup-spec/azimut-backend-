const pool = require('./database');

(async () => {
  try {
    for (const t of ['delivery_routes', 'delivery_route_stops', 'delivery_schedules']) {
      const cols = await pool.query(`
        SELECT column_name, data_type
        FROM information_schema.columns
        WHERE table_name = $1
        ORDER BY ordinal_position
      `, [t]);
      console.log(`\n=== ${t} ===`);
      console.table(cols.rows);

      const data = await pool.query(`SELECT * FROM ${t} LIMIT 3`);
      console.log(`Dati (max 3 righe):`);
      console.table(data.rows);
    }

    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();