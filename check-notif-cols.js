require('dotenv').config();
const pool = require('./database');
const run = async () => {
  try {
    console.log('=== COLONNE notifications ===');
    const n = await pool.query(`
      SELECT column_name, data_type, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_schema='public' AND table_name='notifications'
      ORDER BY ordinal_position
    `);
    n.rows.forEach(r => console.log(` ${r.column_name} | ${r.data_type} | null=${r.is_nullable} | default=${r.column_default || 'NULL'}`));

    console.log('\n=== CHECK CONSTRAINTS su notifications ===');
    const c = await pool.query(`
      SELECT con.conname, pg_get_constraintdef(con.oid) AS def
      FROM pg_constraint con
      JOIN pg_class cl ON cl.oid = con.conrelid
      WHERE cl.relname = 'notifications' AND con.contype = 'c'
    `);
    c.rows.forEach(r => console.log(` ${r.conname}: ${r.def}`));

    console.log('\n=== VALORI type già usati ===');
    try {
      const t = await pool.query(`SELECT DISTINCT type FROM notifications LIMIT 20`);
      t.rows.forEach(r => console.log(` "${r.type}"`));
      if (t.rowCount === 0) console.log(' (tabella vuota)');
    } catch(e) { console.log(' errore:', e.message); }

  } catch (e) { console.error(e.message); }
  finally { await pool.end(); }
};
run();
