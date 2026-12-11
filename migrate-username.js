const pool = require('./database');

(async () => {
  try {
    console.log('=== MIGRATION USERNAME ===\n');

    // 1. Aggiungi colonna
    await pool.query(`
      ALTER TABLE users ADD COLUMN IF NOT EXISTS username VARCHAR(100)
    `);
    console.log('✅ Colonna username aggiunta');

    // 2. Indice unico
    await pool.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_unique
      ON users(LOWER(username))
      WHERE username IS NOT NULL
    `);
    console.log('✅ Indice unico creato');

    // 3. Popola username per utenti esistenti
    const users = await pool.query(`
      SELECT u.id, u.email, u.role FROM users u WHERE u.username IS NULL ORDER BY u.id
    `);

    console.log(`\n${users.rowCount} utenti senza username`);

    for (const u of users.rows) {
      let newUsername;

      if (u.role === 'cliente') {
        const c = await pool.query(
          'SELECT username FROM clients WHERE user_id = $1 LIMIT 1',
          [u.id]
        );
        newUsername = c.rows[0]?.username || u.email.split('@')[0];
      } else {
        newUsername = u.email.split('@')[0];
      }

      let finalUsername = newUsername;
      let suffix = 1;
      while (true) {
        const check = await pool.query(
          'SELECT id FROM users WHERE LOWER(username) = LOWER($1) AND id != $2',
          [finalUsername, u.id]
        );
        if (check.rowCount === 0) break;
        suffix++;
        finalUsername = `${newUsername}${suffix}`;
      }

      await pool.query(
        'UPDATE users SET username = $1 WHERE id = $2',
        [finalUsername, u.id]
      );
      console.log(`  ✓ ${u.email} → ${finalUsername}`);
    }

    const final = await pool.query('SELECT id, email, username, role FROM users ORDER BY id');
    console.log('\n=== USERS FINALI ===');
    console.table(final.rows);

    console.log('\n🎉 Migration completata!');
    process.exit(0);
  } catch (e) {
    console.error('❌ ERRORE:', e.message);
    console.error('  Detail:', e.detail);
    process.exit(1);
  }
})();