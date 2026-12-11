const pool = require('./database');
(async () => {
  try {
    const t = await pool.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_name LIKE 'whatsapp%'
      ORDER BY table_name
    `);
    console.log('=== TABELLE WHATSAPP ===');
    t.rows.forEach(x => console.log(' -', x.table_name));

    console.log('\n=== COLONNE whatsapp_groups ===');
    const c1 = await pool.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_name = 'whatsapp_groups' ORDER BY ordinal_position
    `);
    c1.rows.forEach(x => console.log(' -', x.column_name));

    console.log('\n=== COLONNE whatsapp_group_messages ===');
    const c2 = await pool.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_name = 'whatsapp_group_messages' ORDER BY ordinal_position
    `);
    c2.rows.forEach(x => console.log(' -', x.column_name));

    console.log('\n=== CONTEGGI ===');
    for (const row of t.rows) {
      try {
        const c = await pool.query(`SELECT COUNT(*) FROM ${row.table_name}`);
        console.log(` ${row.table_name}: ${c.rows[0].count}`);
      } catch (e) {
        console.log(` ${row.table_name}: errore`);
      }
    }
    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();