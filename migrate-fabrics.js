// migrate-fabrics.js
const pool = require('./database');

(async () => {
  try {
    console.log('=== MIGRATION TESSUTI (FABRICS) ===\n');

    // 1. Tabella fabrics
    console.log('1. Creo tabella fabrics...');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS fabrics (
        id SERIAL PRIMARY KEY,
        code VARCHAR(50) UNIQUE,
        name VARCHAR(200) NOT NULL,
        description TEXT,
        notes TEXT,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_fabrics_name ON fabrics(name);
      CREATE INDEX IF NOT EXISTS idx_fabrics_active ON fabrics(is_active) WHERE is_active = TRUE;
    `);
    console.log('   ✅ fabrics creata');

    // 2. Tabella fabric_images
    console.log('2. Creo tabella fabric_images...');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS fabric_images (
        id SERIAL PRIMARY KEY,
        fabric_id INTEGER REFERENCES fabrics(id) ON DELETE CASCADE,
        url VARCHAR(500) NOT NULL,
        alt_text VARCHAR(200),
        position INTEGER DEFAULT 0,
        is_primary BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_fabric_images_fabric
      ON fabric_images(fabric_id, position)
    `);
    console.log('   ✅ fabric_images creata');

    // 3. Collega tessuto a valori opzione
    console.log('3. Aggiungo fabric_id a product_option_values...');
    await pool.query(`
      ALTER TABLE product_option_values
        ADD COLUMN IF NOT EXISTS fabric_id INTEGER REFERENCES fabrics(id) ON DELETE SET NULL
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_pov_fabric
      ON product_option_values(fabric_id)
      WHERE fabric_id IS NOT NULL
    `);
    console.log('   ✅ fabric_id aggiunto');

    // 4. Tabella option_value_images (foto specifiche per valore, non condivise)
    console.log('4. Creo tabella option_value_images...');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS option_value_images (
        id SERIAL PRIMARY KEY,
        option_value_id INTEGER REFERENCES product_option_values(id) ON DELETE CASCADE,
        url VARCHAR(500) NOT NULL,
        alt_text VARCHAR(200),
        position INTEGER DEFAULT 0,
        is_primary BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_option_value_images_value
      ON option_value_images(option_value_id, position)
    `);
    console.log('   ✅ option_value_images creata');

    // 5. Verifica
    console.log('\n=== VERIFICA ===');
    const tables = await pool.query(`
      SELECT table_name FROM information_schema.tables
      WHERE table_name IN ('fabrics', 'fabric_images', 'option_value_images')
      ORDER BY table_name
    `);
    console.log('Tabelle:');
    console.table(tables.rows);

    const fabricCols = await pool.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_name = 'fabrics' ORDER BY ordinal_position
    `);
    console.log('Colonne fabrics:');
    console.table(fabricCols.rows);

    const povCols = await pool.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_name = 'product_option_values' AND column_name = 'fabric_id'
    `);
    console.log('product_option_values.fabric_id:',
      povCols.rows.length > 0 ? 'OK' : 'MANCANTE');

    console.log('\n🎉 Migration completata!');
    process.exit(0);
  } catch (e) {
    console.error('❌ ERRORE:', e.message);
    console.error('  Detail:', e.detail || '');
    process.exit(1);
  }
})();