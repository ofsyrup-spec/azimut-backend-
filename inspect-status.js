require('dotenv').config();
const pool = require('./database');
const run = async () => {
  try {
    for (const t of ['quotes','orders','invoices']) {
      const r = await pool.query(`SELECT con.conname, pg_get_constraintdef(con.oid) AS def FROM pg_constraint con JOIN pg_class c ON c.oid = con.conrelid WHERE c.relname = $1 AND con.contype = 'c'`, [t]);
      console.log(`\n=== ${t.toUpperCase()} ===`);
      r.rows.forEach(x => console.log(` ${x.conname}:\n   ${x.def}\n`));
    }
  } catch (e) { console.error(e.message); }
  finally { await pool.end(); }
};
run();
