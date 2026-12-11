const pool = require('./database');
(async () => {
  for (const t of ['invoices', 'purchase_invoices']) {
    const r = await pool.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_name = $1 AND column_name IN ('client_id', 'supplier_id', 'invoice_number', 'invoice_date', 'due_date', 'subtotal_net', 'iva_amount', 'total_gross', 'payment_status', 'status')
      ORDER BY column_name
    `, [t]);
    console.log(`\n=== ${t} ===`);
    console.table(r.rows);
  }
  process.exit(0);
})();