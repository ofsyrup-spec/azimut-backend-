const pool = require('./database');
(async () => {
  const tabelle = ['cart_items', 'prices_by_role', 'invoices', 'invoice_lines', 'quote_lines'];
  for (const t of tabelle) {
    console.log(`\n=== ${t} ===`);
    try {
      const r = await pool.query(`
        SELECT column_name, data_type
        FROM information_schema.columns
        WHERE table_name = $1
        ORDER BY ordinal_position
      `, [t]);
      r.rows.forEach(x => console.log(` - ${x.column_name} (${x.data_type})`));
    } catch (e) {
      console.log('  errore:', e.message);
    }
  }
  process.exit(0);
})();