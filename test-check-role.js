const pool = require('./database');

(async () => {
  try {
    // Trova il vincolo CHECK sulla colonna role di users
    const r = await pool.query(`
      SELECT pg_get_constraintdef(c.oid) AS definition
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      WHERE t.relname = 'users'
        AND c.conname = 'users_role_check'
    `);

    if (r.rowCount === 0) {
      console.log('Vincolo users_role_check NON trovato');
    } else {
      console.log('Definizione attuale del vincolo:');
      console.log('  ', r.rows[0].definition);
    }

    // Vedi anche quali valori sono in uso
    const roles = await pool.query(`
      SELECT DISTINCT role FROM users WHERE role IS NOT NULL
    `);
    console.log('\nValori di role attualmente in uso:');
    roles.rows.forEach(x => console.log('  -', x.role));

    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();