// migrate-tracking.js
// Migration per tracking consegne in tempo reale
const pool = require('./database');

(async () => {
  try {
    console.log('=== MIGRATION TRACKING ===\n');

    // 1. Ruolo "corriere" su users
    console.log('1. Aggiungo ruolo "corriere"...');
    await pool.query(`
      ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check
    `);
    await pool.query(`
      ALTER TABLE users ADD CONSTRAINT users_role_check
      CHECK (role IN ('admin', 'operatore', 'cliente', 'corriere'))
    `);
    console.log('   ✅ Ruolo "corriere" abilitato');

    // 2. Coordinate su ddt (ultima posizione corriere per questo DDT)
    console.log('2. Aggiungo coordinate a ddt...');
    await pool.query(`
      ALTER TABLE ddt
        ADD COLUMN IF NOT EXISTS current_lat NUMERIC(10, 7),
        ADD COLUMN IF NOT EXISTS current_lng NUMERIC(10, 7),
        ADD COLUMN IF NOT EXISTS last_position_at TIMESTAMP,
        ADD COLUMN IF NOT EXISTS assigned_courier_id INTEGER,
        ADD COLUMN IF NOT EXISTS delivery_started_at TIMESTAMP,
        ADD COLUMN IF NOT EXISTS delivery_completed_at TIMESTAMP,
        ADD COLUMN IF NOT EXISTS delivery_eta TIMESTAMP
    `);
    console.log('   ✅ ddt aggiornata');

    // 3. Coordinate su delivery_route_stops
    console.log('3. Aggiungo coordinate a delivery_route_stops...');
    await pool.query(`
      ALTER TABLE delivery_route_stops
        ADD COLUMN IF NOT EXISTS lat NUMERIC(10, 7),
        ADD COLUMN IF NOT EXISTS lng NUMERIC(10, 7),
        ADD COLUMN IF NOT EXISTS address TEXT,
        ADD COLUMN IF NOT EXISTS arrived_at TIMESTAMP,
        ADD COLUMN IF NOT EXISTS completed_at TIMESTAMP
    `);
    console.log('   ✅ delivery_route_stops aggiornata');

    // 4. Tabella delivery_tracking (storico posizioni)
    console.log('4. Creo tabella delivery_tracking...');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS delivery_tracking (
        id SERIAL PRIMARY KEY,
        ddt_id INTEGER REFERENCES ddt(id) ON DELETE CASCADE,
        route_id INTEGER REFERENCES delivery_routes(id) ON DELETE CASCADE,
        courier_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        lat NUMERIC(10, 7) NOT NULL,
        lng NUMERIC(10, 7) NOT NULL,
        accuracy NUMERIC(8, 2),
        speed NUMERIC(8, 2),
        heading NUMERIC(6, 2),
        recorded_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_delivery_tracking_ddt
      ON delivery_tracking(ddt_id, recorded_at DESC)
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_delivery_tracking_courier
      ON delivery_tracking(courier_id, recorded_at DESC)
    `);
    console.log('   ✅ delivery_tracking creata');

    // 5. Tabella delivery_events (eventi/stati)
    console.log('5. Creo tabella delivery_events...');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS delivery_events (
        id SERIAL PRIMARY KEY,
        ddt_id INTEGER REFERENCES ddt(id) ON DELETE CASCADE,
        route_id INTEGER REFERENCES delivery_routes(id) ON DELETE CASCADE,
        courier_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        event_type VARCHAR(50) NOT NULL,
        lat NUMERIC(10, 7),
        lng NUMERIC(10, 7),
        note TEXT,
        metadata JSONB,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_delivery_events_ddt
      ON delivery_events(ddt_id, created_at DESC)
    `);
    console.log('   ✅ delivery_events creata');

    // 6. Tabella push_tokens (notifiche FCM)
    console.log('6. Creo tabella push_tokens...');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS push_tokens (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        token TEXT NOT NULL UNIQUE,
        platform VARCHAR(20) NOT NULL,
        device_info VARCHAR(255),
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT NOW(),
        last_used_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_push_tokens_user
      ON push_tokens(user_id)
      WHERE is_active = TRUE
    `);
    console.log('   ✅ push_tokens creata');

    // 7. Verifica finale
    console.log('\n=== VERIFICA ===');
    const tables = await pool.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_name IN ('delivery_tracking', 'delivery_events', 'push_tokens')
      ORDER BY table_name
    `);
    console.log('Tabelle create:');
    console.table(tables.rows);

    const ddtCols = await pool.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_name = 'ddt'
        AND column_name IN ('current_lat', 'current_lng', 'assigned_courier_id', 'delivery_eta')
      ORDER BY column_name
    `);
    console.log('Nuove colonne ddt:');
    console.table(ddtCols.rows);

    const roles = await pool.query(`
      SELECT DISTINCT role FROM users ORDER BY role
    `);
    console.log('Ruoli utenti:');
    console.table(roles.rows);

    console.log('\n🎉 Migration completata!');
    process.exit(0);
  } catch (e) {
    console.error('❌ ERRORE:', e.message);
    console.error(e.detail || '');
    process.exit(1);
  }
})();