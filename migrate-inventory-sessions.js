const pool = require('./database');

(async () => {
  try {
    console.log('=== MIGRATION inventory_sessions ===\n');

    // 1. Tabella testata inventario
    await pool.query(`
      CREATE TABLE IF NOT EXISTS inventory_sessions (
        id SERIAL PRIMARY KEY,
        session_number VARCHAR(50) UNIQUE,
        name VARCHAR(255) NOT NULL,
        description TEXT,
        category_filter INTEGER[],
        status VARCHAR(30) DEFAULT 'bozza',
        started_at TIMESTAMP,
        closed_at TIMESTAMP,
        reopened_at TIMESTAMP,
        reopen_count INTEGER DEFAULT 0,
        total_products INTEGER DEFAULT 0,
        counted_products INTEGER DEFAULT 0,
        differences_count INTEGER DEFAULT 0,
        total_difference_value NUMERIC(12,2) DEFAULT 0,
        notes TEXT,
        created_by INTEGER,
        closed_by INTEGER,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW(),
        deleted_at TIMESTAMP
      )
    `);
    console.log('✅ Tabella inventory_sessions creata');

    // 2. Tabella righe inventario
    await pool.query(`
      CREATE TABLE IF NOT EXISTS inventory_session_lines (
        id SERIAL PRIMARY KEY,
        session_id INTEGER NOT NULL REFERENCES inventory_sessions(id) ON DELETE CASCADE,
        product_id INTEGER NOT NULL REFERENCES products(id),
        product_code VARCHAR(100),
        product_name VARCHAR(255),
        category_name VARCHAR(255),
        expected_quantity INTEGER DEFAULT 0,
        counted_quantity INTEGER,
        difference INTEGER,
        unit_cost NUMERIC(12,2) DEFAULT 0,
        difference_value NUMERIC(12,2) DEFAULT 0,
        counted BOOLEAN DEFAULT FALSE,
        counted_at TIMESTAMP,
        counted_by INTEGER,
        notes TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    console.log('✅ Tabella inventory_session_lines creata');

    // 3. Indici
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_inventory_sessions_status ON inventory_sessions(status)
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_inventory_session_lines_session ON inventory_session_lines(session_id)
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_inventory_session_lines_product ON inventory_session_lines(product_id)
    `);
    console.log('✅ Indici creati');

    // 4. Verifica
    const tables = await pool.query(`
      SELECT table_name FROM information_schema.tables
      WHERE table_name IN ('inventory_sessions', 'inventory_session_lines')
      ORDER BY table_name
    `);
    console.log('\n=== TABELLE ===');
    console.table(tables.rows);

    console.log('\n🎉 Migration completata!');
    process.exit(0);
  } catch (e) {
    console.error('❌ ERRORE:', e.message);
    console.error('  Detail:', e.detail);
    process.exit(1);
  }
})();