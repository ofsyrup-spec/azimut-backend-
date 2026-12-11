// migrate-agente.js
const pool = require('./database');

(async () => {
  try {
    console.log('=== MIGRATION AGENTE ===\n');

    console.log('1. Aggiungo ruolo "agente"...');
    await pool.query(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check`);
    await pool.query(`
      ALTER TABLE users ADD CONSTRAINT users_role_check
      CHECK (role IN ('admin', 'operatore', 'cliente', 'corriere', 'agente'))
    `);
    console.log('   ✅ Ruolo "agente" abilitato');

    console.log('2. Aggiungo assigned_agent_id a clients...');
    await pool.query(`
      ALTER TABLE clients
        ADD COLUMN IF NOT EXISTS assigned_agent_id INTEGER REFERENCES users(id) ON DELETE SET NULL
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_clients_assigned_agent
      ON clients(assigned_agent_id)
      WHERE assigned_agent_id IS NOT NULL
    `);
    console.log('   ✅ clients.assigned_agent_id creata');

    console.log('3. Aggiungo agent_id a quotes...');
    await pool.query(`
      ALTER TABLE quotes
        ADD COLUMN IF NOT EXISTS agent_id INTEGER REFERENCES users(id) ON DELETE SET NULL
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_quotes_agent
      ON quotes(agent_id)
      WHERE agent_id IS NOT NULL
    `);
    console.log('   ✅ quotes.agent_id creata');

    console.log('4. Aggiungo agent_id a orders...');
    await pool.query(`
      ALTER TABLE orders
        ADD COLUMN IF NOT EXISTS agent_id INTEGER REFERENCES users(id) ON DELETE SET NULL
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_orders_agent
      ON orders(agent_id)
      WHERE agent_id IS NOT NULL
    `);
    console.log('   ✅ orders.agent_id creata');

    console.log('\n=== VERIFICA ===');
    const roles = await pool.query(`SELECT DISTINCT role FROM users ORDER BY role`);
    console.log('Ruoli utenti:');
    console.table(roles.rows);

    const clientCols = await pool.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_name = 'clients' AND column_name = 'assigned_agent_id'
    `);
    console.log('clients.assigned_agent_id:', clientCols.rows.length > 0 ? 'OK' : 'MANCANTE');

    const quoteCols = await pool.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_name = 'quotes' AND column_name = 'agent_id'
    `);
    console.log('quotes.agent_id:', quoteCols.rows.length > 0 ? 'OK' : 'MANCANTE');

    const orderCols = await pool.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_name = 'orders' AND column_name = 'agent_id'
    `);
    console.log('orders.agent_id:', orderCols.rows.length > 0 ? 'OK' : 'MANCANTE');

    console.log('\n🎉 Migration completata!');
    process.exit(0);
  } catch (e) {
    console.error('❌ ERRORE:', e.message);
    console.error('  Detail:', e.detail || '');
    process.exit(1);
  }
})();