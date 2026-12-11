const pool = require('./database');
const bcrypt = require('bcryptjs');

(async () => {
  try {
    console.log('=== TEST CREAZIONE CLIENTE ===\n');

    // 1. Crea utente
    const email = `test-${Date.now()}@test.it`;
    console.log('1. Creo utente:', email);

    const hashedPassword = await bcrypt.hash('test123', 10);
    const userResult = await pool.query(`
      INSERT INTO users (email, password_hash, name, role, is_active)
      VALUES ($1, $2, $3, 'cliente', TRUE)
      RETURNING id
    `, [email, hashedPassword, 'Test Cliente']);

    const userId = userResult.rows[0].id;
    console.log('   ✅ Utente creato, id =', userId);

    // 2. Crea cliente
    console.log('\n2. Creo cliente...');

    const clientResult = await pool.query(`
      INSERT INTO clients (
        user_id, company_name, vat_number, email, phone, address,
        city, postal_code, province, role_id, default_discount,
        username, is_active
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, TRUE)
      RETURNING id, company_name
    `, [
      userId, 'TEST CLIENTE', null, email, null, null,
      null, null, null, null, 0, email
    ]);

    console.log('   ✅ Cliente creato:', clientResult.rows[0]);

    // Pulizia
    await pool.query('DELETE FROM clients WHERE id = $1', [clientResult.rows[0].id]);
    await pool.query('DELETE FROM users WHERE id = $1', [userId]);
    console.log('\n🧹 Test ripulito');
    console.log('\n✅ TUTTO OK - Il DB accetta la creazione');

    process.exit(0);
  } catch (e) {
    console.error('\n❌ ERRORE:');
    console.error('  Message:', e.message);
    console.error('  Code:', e.code);
    console.error('  Detail:', e.detail);
    console.error('  Column:', e.column);
    console.error('  Constraint:', e.constraint);
    console.error('  Table:', e.table);
    process.exit(1);
  }
})();