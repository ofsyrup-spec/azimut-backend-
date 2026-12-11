const pool = require('./database');

(async () => {
  try {
    console.log('=== Aggiungo invoice_id a quotes ===\n');

    // 1. Aggiungi invoice_id
    await pool.query(`
      ALTER TABLE quotes
      ADD COLUMN IF NOT EXISTS invoice_id INTEGER REFERENCES invoices(id)
    `);
    console.log('✅ Colonna invoice_id aggiunta');

    // 2. Aggiungi order_id se manca
    await pool.query(`
      ALTER TABLE quotes
      ADD COLUMN IF NOT EXISTS order_id INTEGER REFERENCES orders(id)
    `);
    console.log('✅ Colonna order_id verificata');

    // 3. Aggiungi approved_by/approved_at se mancano
    await pool.query(`
      ALTER TABLE quotes
      ADD COLUMN IF NOT EXISTS approved_by INTEGER,
      ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP
    `);
    console.log('✅ Colonne approved_by/approved_at verificate');

    // 4. Verifica
    const cols = await pool.query(`
      SELECT column_name, data_type FROM information_schema.columns
      WHERE table_name = 'quotes' ORDER BY ordinal_position
    `);
    console.log('\n=== COLONNE quotes ===');
    console.table(cols.rows);

    console.log('\n🎉 Fatto!');
    process.exit(0);
  } catch (e) {
    console.error('❌ ERRORE:', e.message);
    console.error('  Detail:', e.detail);
    process.exit(1);
  }
})();