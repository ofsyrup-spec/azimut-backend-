require('dotenv').config();
const pool = require('./database');
const run = async () => {
  try {
    console.log('=== ORDINI RECENTI ===');
    const o = await pool.query(`
      SELECT id, order_number, order_date, status, client_id, total_gross
      FROM orders
      ORDER BY id DESC LIMIT 10
    `);
    o.rows.forEach(r => console.log(JSON.stringify(r)));

    console.log('\n=== PREVENTIVI RECENTI ===');
    const q = await pool.query(`
      SELECT id, quote_number, quote_date, status, client_id, total_gross
      FROM quotes
      ORDER BY id DESC LIMIT 10
    `);
    q.rows.forEach(r => console.log(JSON.stringify(r)));

    console.log('\n=== RIGHE ORDINE ===');
    const ol = await pool.query(`
      SELECT ol.id, ol.order_id, ol.product_code, ol.product_name, ol.quantity_ordered, ol.total_net_line
      FROM order_lines ol
      ORDER BY ol.id DESC LIMIT 10
    `);
    ol.rows.forEach(r => console.log(JSON.stringify(r)));
  } catch (e) { console.error(e.message); }
  finally { await pool.end(); }
};
run();
