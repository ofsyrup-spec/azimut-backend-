const pool = require('./database');

(async () => {
  try {
    console.log('=== MIGRATION purchase_invoices ===\n');

    // 1. Aggiungi loaded_to_inventory alla fattura (flag globale)
    await pool.query(`
      ALTER TABLE purchase_invoices
      ADD COLUMN IF NOT EXISTS loaded_to_inventory BOOLEAN DEFAULT FALSE
    `);
    console.log('✅ Colonna loaded_to_inventory (fattura) aggiunta');

    // 2. Aggiungi loaded_to_inventory alla riga
    await pool.query(`
      ALTER TABLE purchase_invoice_lines
      ADD COLUMN IF NOT EXISTS loaded_to_inventory BOOLEAN DEFAULT FALSE
    `);
    console.log('✅ Colonna loaded_to_inventory (righe) aggiunta');

    // 3. Aggiungi loaded_at alla fattura
    await pool.query(`
      ALTER TABLE purchase_invoices
      ADD COLUMN IF NOT EXISTS loaded_at TIMESTAMP
    `);
    console.log('✅ Colonna loaded_at aggiunta');

    // 4. Verifica
    const cols = await pool.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_name = 'purchase_invoices'
        AND column_name IN ('loaded_to_inventory', 'loaded_at')
    `);
    console.log('\n=== COLONNE AGGIUNTE ===');
    console.table(cols.rows);

    console.log('\n🎉 Migration completata!');
    process.exit(0);
  } catch (e) {
    console.error('❌ ERRORE:', e.message);
    process.exit(1);
  }
})();