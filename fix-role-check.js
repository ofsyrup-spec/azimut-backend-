const pool = require('./database');

(async () => {
  try {
    // Rimuovi il vecchio vincolo
    await pool.query(`
      ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check
    `);
    console.log('✅ Vecchio vincolo rimosso');

    // Ricrealo con i valori giusti (aggiunto 'cliente')
    await pool.query(`
      ALTER TABLE users ADD CONSTRAINT users_role_check
      CHECK (role IN (
        'admin',
        'operatore',
        'cliente',
        'ricambista',
        'gommista',
        'carrozziere',
        'officina',
        'privato'
      ))
    `);
    console.log('✅ Nuovo vincolo creato (con "cliente")');

    // Verifica
    const r = await pool.query(`
      SELECT pg_get_constraintdef(c.oid) AS definition
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      WHERE t.relname = 'users' AND c.conname = 'users_role_check'
    `);
    console.log('\nDefinizione attuale:');
    console.log('  ', r.rows[0].definition);

    process.exit(0);
  } catch (e) {
    console.error('❌ ERRORE:', e.message);
    process.exit(1);
  }
})();