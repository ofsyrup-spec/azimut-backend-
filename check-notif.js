require('dotenv').config();
const pool = require('./database');
const run = async () => {
  try {
    console.log('=== ULTIME 5 NOTIFICHE ===');
    const n = await pool.query(`
      SELECT id, user_id, title, message, link, is_read, created_at
      FROM notifications
      ORDER BY id DESC LIMIT 5
    `);
    if (n.rowCount === 0) console.log(' ❌ Nessuna notifica trovata');
    else n.rows.forEach(r => console.log(JSON.stringify(r)));

    console.log('\n=== UTENTI ADMIN/OPERATORE ===');
    const u = await pool.query(`
      SELECT id, username, role, is_active FROM users
      WHERE role IN ('admin', 'operatore') ORDER BY id
    `);
    u.rows.forEach(r => console.log(JSON.stringify(r)));

    console.log('\n=== ORDINI RECENTI ===');
    const o = await pool.query(`
      SELECT id, order_number, status, client_id, total_gross
      FROM orders ORDER BY id DESC LIMIT 5
    `);
    o.rows.forEach(r => console.log(JSON.stringify(r)));

  } catch (e) { console.error(e.message); }
  finally { await pool.end(); }
};
run();
