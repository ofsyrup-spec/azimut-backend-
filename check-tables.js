const pool = require('./database');

const tables = [
  'purchase_invoices',
  'purchase_invoice_lines',
  'supplier_returns',
  'supplier_return_lines',
  'supplier_payments',
  'supplier_advances',
  'ddt',
  'ddt_lines',
  'suppliers',
  'inventory_movements',
  'inventory',
];

(async () => {
  try {
    console.log('=== STATO TABELLE CICLO PASSIVO ===\n');

    for (const t of tables) {
      const r = await pool.query(`
        SELECT COUNT(*) AS cnt FROM information_schema.tables
        WHERE table_name = $1
      `, [t]);

      if (parseInt(r.rows[0].cnt) === 0) {
        console.log(`❌ ${t} — NON esiste`);
        continue;
      }

      const c = await pool.query(`SELECT COUNT(*) FROM ${t}`);
      console.log(`✅ ${t} — ${c.rows[0].count} righe`);
    }

    console.log('\n=== TABELLE CHE NON HAI ===\n');
    const missing = ['supplier_orders', 'supplier_order_lines', 'credit_notes', 'credit_note_lines'];
    for (const t of missing) {
      const r = await pool.query(`
        SELECT COUNT(*) AS cnt FROM information_schema.tables
        WHERE table_name = $1
      `, [t]);
      if (parseInt(r.rows[0].cnt) === 0) {
        console.log(`❌ ${t} — DA CREARE`);
      } else {
        console.log(`✅ ${t} — esiste`);
      }
    }

    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();