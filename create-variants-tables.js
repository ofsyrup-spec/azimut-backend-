const pool = require('./database');

(async () => {
  try {
    console.log('=== CREAZIONE TABELLE VARIANTI ===\n');

    // 1. product_options - definizione opzioni (Taglia, Colore, ecc.)
    console.log('1. Creo product_options...');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS product_options (
        id SERIAL PRIMARY KEY,
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        name VARCHAR(100) NOT NULL,
        display_order INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_product_options_product
      ON product_options(product_id)
    `);
    console.log('   ✅ product_options creata');

    // 2. product_option_values - valori (S, M, L / Nero, Grigio)
    console.log('\n2. Creo product_option_values...');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS product_option_values (
        id SERIAL PRIMARY KEY,
        option_id INTEGER NOT NULL REFERENCES product_options(id) ON DELETE CASCADE,
        value VARCHAR(100) NOT NULL,
        hex_color VARCHAR(20),
        display_order INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_option_values_option
      ON product_option_values(option_id)
    `);
    console.log('   ✅ product_option_values creata');

    // 3. product_variants - combinazioni (Nero-M, Nero-L)
    console.log('\n3. Creo product_variants...');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS product_variants (
        id SERIAL PRIMARY KEY,
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        sku VARCHAR(100),
        variant_label VARCHAR(255) NOT NULL,
        price_net NUMERIC(10,2),
        price_gross NUMERIC(10,2),
        supplier_price NUMERIC(10,2),
        discount_percent NUMERIC(5,2) DEFAULT 0,
        image_url VARCHAR(500),
        barcode VARCHAR(100),
        weight_kg NUMERIC(8,3),
        is_active BOOLEAN DEFAULT TRUE,
        display_order INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_product_variants_product
      ON product_variants(product_id)
    `);
    await pool.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_product_variants_sku
      ON product_variants(sku) WHERE sku IS NOT NULL
    `);
    console.log('   ✅ product_variants creata');

    // 4. variant_option_values - collega varianti a valori (Nero + M)
    console.log('\n4. Creo variant_option_values...');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS variant_option_values (
        id SERIAL PRIMARY KEY,
        variant_id INTEGER NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
        option_id INTEGER NOT NULL REFERENCES product_options(id) ON DELETE CASCADE,
        option_value_id INTEGER NOT NULL REFERENCES product_option_values(id) ON DELETE CASCADE,
        UNIQUE(variant_id, option_id)
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_variant_option_values_variant
      ON variant_option_values(variant_id)
    `);
    console.log('   ✅ variant_option_values creata');

    // 5. inventory_by_variant - stock per variante
    console.log('\n5. Creo inventory_by_variant...');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS inventory_by_variant (
        id SERIAL PRIMARY KEY,
        variant_id INTEGER NOT NULL UNIQUE REFERENCES product_variants(id) ON DELETE CASCADE,
        quantity INTEGER DEFAULT 0,
        min_stock INTEGER DEFAULT 0,
        max_stock INTEGER DEFAULT 100,
        last_updated TIMESTAMP DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_inventory_variant
      ON inventory_by_variant(variant_id)
    `);
    console.log('   ✅ inventory_by_variant creata');

    // Verifica
    console.log('\n=== VERIFICA ===');
    const tables = await pool.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_name IN (
        'product_options',
        'product_option_values',
        'product_variants',
        'variant_option_values',
        'inventory_by_variant'
      )
      ORDER BY table_name
    `);
    console.log('Tabelle create:');
    tables.rows.forEach(t => console.log('  ✅', t.table_name));

    console.log('\n🎉 Setup completato!');
    process.exit(0);
  } catch (e) {
    console.error('\n❌ ERRORE:', e.message);
    console.error('  Detail:', e.detail);
    process.exit(1);
  }
})();