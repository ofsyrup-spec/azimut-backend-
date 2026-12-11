const pool = require('./database');

(async () => {
  try {
    console.log('=== MIGRATION INTEGRAZIONI ===\n');

    // 1. Colonna FiC su invoices
    console.log('1. Aggiungo colonne FiC a invoices...');
    await pool.query(`
      ALTER TABLE invoices
        ADD COLUMN IF NOT EXISTS fic_status VARCHAR(30) DEFAULT 'da_inviare',
        ADD COLUMN IF NOT EXISTS fic_id VARCHAR(100),
        ADD COLUMN IF NOT EXISTS fic_sent_at TIMESTAMP,
        ADD COLUMN IF NOT EXISTS fic_error TEXT
    `);
    console.log('   ✅ invoices aggiornata');

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_invoices_fic_status
      ON invoices(fic_status)
      WHERE deleted_at IS NULL
    `);
    console.log('   ✅ Indice FiC creato');

    // 2. Tabella log GoldOK
    console.log('2. Creo tabella goldok_log...');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS goldok_log (
        id SERIAL PRIMARY KEY,
        data_type VARCHAR(50) NOT NULL,
        file_path VARCHAR(500),
        records_count INTEGER DEFAULT 0,
        status VARCHAR(30) DEFAULT 'ok',
        error TEXT,
        created_by INTEGER,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    console.log('   ✅ goldok_log creata');

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_goldok_log_created
      ON goldok_log(created_at DESC)
    `);
    console.log('   ✅ Indice goldok_log creato');

    // 3. Verifica
    console.log('\n=== VERIFICA ===');

    const invCols = await pool.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_name = 'invoices'
        AND column_name LIKE 'fic_%'
      ORDER BY column_name
    `);
    console.log('Colonne FiC su invoices:');
    console.table(invCols.rows);

    const tables = await pool.query(`
      SELECT table_name FROM information_schema.tables
      WHERE table_name = 'goldok_log'
    `);
    console.log('Tabella goldok_log:');
    console.table(tables.rows);

    console.log('\n🎉 Migration completata!');
    process.exit(0);
  } catch (e) {
    console.error('❌ ERRORE:', e.message);
    console.error('  Detail:', e.detail);
    process.exit(1);
  }
})();