const pool = require('./database');

(async () => {
  try {
    console.log('=== MIGRATION password_plain ===\n');

    await pool.query(`
      ALTER TABLE users ADD COLUMN IF NOT EXISTS password_plain VARCHAR(50)
    `);
    console.log('✅ Colonna password_plain aggiunta');

    const admin = await pool.query(
      "SELECT id FROM users WHERE username = 'admin' LIMIT 1"
    );
    if (admin.rowCount > 0) {
      await pool.query(
        "UPDATE users SET password_plain = 'admin123' WHERE username = 'admin'"
      );
      console.log('✅ Admin: password_plain = admin123');
    }

    const result = await pool.query(`
      UPDATE users SET password_plain = COALESCE(password_plain, 'password')
      WHERE password_plain IS NULL
      RETURNING id, username, role
    `);
    console.log(`✅ ${result.rowCount} utenti aggiornati con default 'password'`);

    const final = await pool.query(
      'SELECT id, email, username, role, password_plain FROM users ORDER BY id'
    );
    console.log('\n=== USERS ===');
    console.table(final.rows);

    console.log('\n🎉 Migration completata!');
    process.exit(0);
  } catch (e) {
    console.error('❌ ERRORE:', e.message);
    process.exit(1);
  }
})();