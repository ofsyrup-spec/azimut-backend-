const pool = require('./database');

(async () => {
  try {
    console.log('=== MIGRATION Resi + Note Credito ===\n');

    // 1. ARRICCHISCI supplier_returns
    console.log('1. Arricchisco supplier_returns...');
    await pool.query(`
      ALTER TABLE supplier_returns
        ADD COLUMN IF NOT EXISTS supplier_name VARCHAR(255),
        ADD COLUMN IF NOT EXISTS supplier_vat VARCHAR(50),
        ADD COLUMN IF NOT EXISTS supplier_address TEXT,
        ADD COLUMN IF NOT EXISTS purchase_invoice_id INTEGER REFERENCES purchase_invoices(id),
        ADD COLUMN IF NOT EXISTS ddt_id INTEGER REFERENCES ddt(id),
        ADD COLUMN IF NOT EXISTS subtotal_net NUMERIC(12,2) DEFAULT 0,
        ADD COLUMN IF NOT EXISTS iva_amount NUMERIC(12,2) DEFAULT 0,
        ADD COLUMN IF NOT EXISTS total_gross NUMERIC(12,2) DEFAULT 0,
        ADD COLUMN IF NOT EXISTS loaded_to_inventory BOOLEAN DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS loaded_at TIMESTAMP,
        ADD COLUMN IF NOT EXISTS sent_at TIMESTAMP,
        ADD COLUMN IF NOT EXISTS internal_notes TEXT,
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW(),
        ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP
    `);
    console.log('   ✅ supplier_returns arricchita');

    // 2. ARRICCHISCI supplier_return_lines
    console.log('2. Arricchisco supplier_return_lines...');
    await pool.query(`
      ALTER TABLE supplier_return_lines
        ADD COLUMN IF NOT EXISTS vat_rate NUMERIC(5,2) DEFAULT 22,
        ADD COLUMN IF NOT EXISTS discount_percent NUMERIC(5,2) DEFAULT 0,
        ADD COLUMN IF NOT EXISTS total_net_line NUMERIC(12,2),
        ADD COLUMN IF NOT EXISTS total_gross_line NUMERIC(12,2),
        ADD COLUMN IF NOT EXISTS loaded_to_inventory BOOLEAN DEFAULT FALSE
    `);
    console.log('   ✅ supplier_return_lines arricchita');

    // 3. CREA credit_notes
    console.log('3. Creo credit_notes...');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS credit_notes (
        id SERIAL PRIMARY KEY,
        credit_note_number VARCHAR(50) UNIQUE,
        internal_number VARCHAR(50),
        credit_note_date DATE DEFAULT CURRENT_DATE,
        registration_date DATE DEFAULT CURRENT_DATE,
        supplier_id INTEGER REFERENCES suppliers(id),
        supplier_name VARCHAR(255),
        supplier_vat VARCHAR(50),
        supplier_address TEXT,
        purchase_invoice_id INTEGER REFERENCES purchase_invoices(id),
        supplier_return_id INTEGER REFERENCES supplier_returns(id),
        subtotal_net NUMERIC(12,2) DEFAULT 0,
        iva_amount NUMERIC(12,2) DEFAULT 0,
        total_gross NUMERIC(12,2) DEFAULT 0,
        reason VARCHAR(255),
        status VARCHAR(30) DEFAULT 'registrata',
        notes TEXT,
        internal_notes TEXT,
        created_by INTEGER,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW(),
        deleted_at TIMESTAMP
      )
    `);
    console.log('   ✅ credit_notes creata');

    // 4. CREA credit_note_lines
    console.log('4. Creo credit_note_lines...');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS credit_note_lines (
        id SERIAL PRIMARY KEY,
        credit_note_id INTEGER NOT NULL REFERENCES credit_notes(id) ON DELETE CASCADE,
        product_id INTEGER REFERENCES products(id),
        product_code VARCHAR(100),
        product_name VARCHAR(255),
        product_description TEXT,
        quantity INTEGER NOT NULL,
        unit_net_price NUMERIC(12,2),
        discount_percent NUMERIC(5,2) DEFAULT 0,
        vat_rate NUMERIC(5,2) DEFAULT 22,
        total_net_line NUMERIC(12,2),
        total_gross_line NUMERIC(12,2),
        note TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    console.log('   ✅ credit_note_lines creata');

    // 5. INDICI
    console.log('5. Creo indici...');
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_supplier_returns_status ON supplier_returns(status)
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_credit_notes_supplier ON credit_notes(supplier_id)
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_credit_note_lines_note ON credit_note_lines(credit_note_id)
    `);
    console.log('   ✅ Indici creati');

    // 6. VERIFICA
    console.log('\n=== VERIFICA ===');
    const tables = await pool.query(`
      SELECT table_name FROM information_schema.tables
      WHERE table_name IN ('supplier_returns', 'supplier_return_lines', 'credit_notes', 'credit_note_lines')
      ORDER BY table_name
    `);
    console.table(tables.rows);

    console.log('\n🎉 Migration completata!');
    process.exit(0);
  } catch (e) {
    console.error('❌ ERRORE:', e.message);
    console.error('  Detail:', e.detail);
    process.exit(1);
  }
})();