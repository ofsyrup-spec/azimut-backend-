const pool = require('./database');

(async () => {
  try {
    console.log('=== MIGRATION supplier_orders ===\n');

    // 1. Tabella testata ordini fornitore
    await pool.query(`
      CREATE TABLE IF NOT EXISTS supplier_orders (
        id SERIAL PRIMARY KEY,
        order_number VARCHAR(50) UNIQUE,
        order_date DATE DEFAULT CURRENT_DATE,
        expected_date DATE,
        supplier_id INTEGER REFERENCES suppliers(id),
        supplier_name VARCHAR(255),
        supplier_vat VARCHAR(50),
        supplier_address TEXT,
        subtotal_net NUMERIC(12,2) DEFAULT 0,
        transport_amount NUMERIC(12,2) DEFAULT 0,
        transport_vat_rate NUMERIC(5,2) DEFAULT 22,
        transport_vat_amount NUMERIC(12,2) DEFAULT 0,
        total_taxable NUMERIC(12,2) DEFAULT 0,
        iva_amount NUMERIC(12,2) DEFAULT 0,
        total_gross NUMERIC(12,2) DEFAULT 0,
        status VARCHAR(30) DEFAULT 'bozza',
        loaded_to_inventory BOOLEAN DEFAULT FALSE,
        loaded_at TIMESTAMP,
        sent_at TIMESTAMP,
        notes TEXT,
        internal_notes TEXT,
        created_by INTEGER,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW(),
        deleted_at TIMESTAMP
      )
    `);
    console.log('✅ Tabella supplier_orders creata');

    // 2. Tabella righe ordini
    await pool.query(`
      CREATE TABLE IF NOT EXISTS supplier_order_lines (
        id SERIAL PRIMARY KEY,
        order_id INTEGER NOT NULL REFERENCES supplier_orders(id) ON DELETE CASCADE,
        product_id INTEGER REFERENCES products(id),
        product_code VARCHAR(100),
        product_name VARCHAR(255),
        product_description TEXT,
        quantity INTEGER NOT NULL,
        quantity_received INTEGER DEFAULT 0,
        unit_net_price NUMERIC(12,2),
        discount_percent NUMERIC(5,2) DEFAULT 0,
        vat_rate NUMERIC(5,2) DEFAULT 22,
        total_net_line NUMERIC(12,2),
        total_gross_line NUMERIC(12,2),
        note TEXT,
        loaded_to_inventory BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    console.log('✅ Tabella supplier_order_lines creata');

    // 3. Indici
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_supplier_orders_supplier ON supplier_orders(supplier_id)
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_supplier_orders_status ON supplier_orders(status)
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_supplier_order_lines_order ON supplier_order_lines(order_id)
    `);
    console.log('✅ Indici creati');

    // 4. Verifica
    const tables = await pool.query(`
      SELECT table_name FROM information_schema.tables
      WHERE table_name IN ('supplier_orders', 'supplier_order_lines')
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