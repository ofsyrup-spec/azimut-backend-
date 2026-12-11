const pool = require('./database');

(async () => {
  try {
    console.log('=== MIGRATION email nullable ===\n');

    // 1. Rendi email nullable
    await pool.query(`
      ALTER TABLE users ALTER COLUMN email DROP NOT NULL
    `);
    console.log('✅ Colonna email ora accetta NULL');

    // 2. Verifica
    const r = await pool.query(`
      SELECT column_name, is_nullable, data_type
      FROM information_schema.columns
      WHERE table_name = 'users' AND column_name IN ('email', 'username')
    `);
    console.log('\n=== COLONNE ===');
    console.table(r.rows);

    console.log('\n🎉 Migration completata!');
    process.exit(0);
  } catch (e) {
    console.error('❌ ERRORE:', e.message);
    process.exit(1);
  }
})();