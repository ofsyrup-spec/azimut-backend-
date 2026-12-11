const pool = require('./database');

(async () => {
  try {
    // Cerca tabelle con "deliver" o "ddt" nel nome
    const tables = await pool.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_name LIKE '%deliver%' OR table_name LIKE '%ddt%'
      ORDER BY table_name
    `);
    console.log('=== Tabelle correlate ===');
    console.table(tables.rows);

    // Colonne di "deliveries" se esiste
    const d = await pool.query(`
      SELECT column_name, data_type
      FROM information_schema.columns
      WHERE table_name = 'deliveries'
      ORDER BY ordinal_position
    `).catch(() => ({ rows: [] }));
    console.log('\n=== deliveries ===');
    console.table(d.rows);

    // Colonne di "ddt" se esiste
    const ddt = await pool.query(`
      SELECT column_name, data_type
      FROM information_schema.columns
      WHERE table_name = 'ddt'
      ORDER BY ordinal_position
    `).catch(() => ({ rows: [] }));
    console.log('\n=== ddt ===');
    console.table(ddt.rows);

    // Ruoli utenti attuali
    const roles = await pool.query(`
      SELECT DISTINCT role FROM users ORDER BY role
    `);
    console.log('\n=== Ruoli utenti esistenti ===');
    console.table(roles.rows);

    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();