const pool = require('./database');
const bcrypt = require('bcryptjs');

(async () => {
  try {
    // Verifica se esiste già
    const exists = await pool.query(
      "SELECT id FROM users WHERE username = 'agente1'"
    );

    if (exists.rows.length > 0) {
      console.log('⚠️  Utente agente1 già esistente');
      const u = await pool.query(
        "SELECT id, username, name, role FROM users WHERE username = 'agente1'"
      );
      console.table(u.rows);
      process.exit(0);
    }

    // Hash password
    const hashedPassword = await bcrypt.hash('agente123', 10);

    // Inserisci agente
    const r = await pool.query(`
      INSERT INTO users (
        username, name, email, password_hash, password_plain, role, is_active
      ) VALUES ($1, $2, $3, $4, $5, 'agente', TRUE)
      RETURNING id, username, name, email, role
    `, [
      'agente1',
      'Agente Test',
      'agente1@test.local',
      hashedPassword,
      'agente123',
    ]);

    console.log('✅ Agente creato:');
    console.table(r.rows);
    console.log('\nCredenziali di accesso:');
    console.log('  Username: agente1');
    console.log('  Password: agente123');
    console.log('  Ruolo:    agente');

    process.exit(0);
  } catch (e) {
    console.error('❌ ERRORE:', e.message);
    console.error('  Detail:', e.detail || '');
    process.exit(1);
  }
})();