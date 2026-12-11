const pool = require('./database');

(async () => {
  try {
    console.log('=== MIGRATION DESTINAZIONE ===\n');

    await pool.query(`
      ALTER TABLE ddt
        ADD COLUMN IF NOT EXISTS destination_lat NUMERIC(10, 7),
        ADD COLUMN IF NOT EXISTS destination_lng NUMERIC(10, 7),
        ADD COLUMN IF NOT EXISTS destination_formatted TEXT,
        ADD COLUMN IF NOT EXISTS geocoded_at TIMESTAMP
    `);
    console.log('✅ ddt aggiornata');

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_ddt_geocoded
      ON ddt(geocoded_at)
      WHERE destination_lat IS NOT NULL
    `);
    console.log('✅ indice creato');

    const cols = await pool.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_name = 'ddt' AND column_name LIKE 'destination%'
      ORDER BY column_name
    `);
    console.log('\nColonne destination:');
    console.table(cols.rows);

    console.log('\n🎉 Migration completata!');
    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();