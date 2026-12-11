const pool = require('./database');

(async () => {
  try {
    // Prova invoice_lines
    const t1 = await pool.query(`
      SELECT column_name, data_type
      FROM information_schema.columns
      WHERE table_name = 'invoice_lines'
      ORDER BY ordinal_position
    `);
    console.log('=== invoice_lines ===');
    console.table(t1.rows);

    // Prova purchase_invoice_lines
    const t2 = await pool.query(`
      SELECT column_name, data_type
      FROM information_schema.columns
      WHERE table_name = 'purchase_invoice_lines'
      ORDER BY ordinal_position
    `);
    console.log('\n=== purchase_invoice_lines ===');
    console.table(t2.rows);

    // Lista di tutte le tabelle con "line" nel nome
    const all = await pool.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_name LIKE '%line%' OR table_name LIKE '%rig%'
      ORDER BY table_name
    `);
    console.log('\n=== Tabelle con "line" o "rig" nel nome ===');
    console.table(all.rows);

    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();