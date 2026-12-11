const pool = require('./database');

const tables = [
  'supplier_returns',
  'supplier_return_lines',
  'ddt',                    // per vedere se i resi possono collegarsi a DDT
  'purchase_invoices',      // per collegamento a fattura
];

(async () => {
  try {
    for (const t of tables) {
      const cols = await pool.query(`
        SELECT column_name, data_type, is_nullable, column_default
        FROM information_schema.columns
        WHERE table_name = $1
        ORDER BY ordinal_position
      `, [t]);

      if (cols.rowCount === 0) {
        console.log(`\n### ${t} — NON esiste`);
        continue;
      }

      console.log(`\n### ${t} (${cols.rowCount} colonne)`);
      cols.rows.forEach(c => {
        const nullable = c.is_nullable === 'YES' ? '' : ' NOT NULL';
        const def = c.column_default ? ` DEFAULT ${c.column_default}` : '';
        console.log(`  - ${c.column_name} : ${c.data_type}${nullable}${def}`);
      });
    }

    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();