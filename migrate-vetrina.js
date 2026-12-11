const pool = require('./database');

(async () => {
  try {
    console.log('=== MIGRATION VETRINA + SLIDE + LOGHI ===\n');

    // 1. PRODOTTI: is_featured + featured_order
    console.log('1. Aggiungo colonne a products...');
    await pool.query(`
      ALTER TABLE products
        ADD COLUMN IF NOT EXISTS is_featured BOOLEAN DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS featured_order INTEGER DEFAULT 0
    `);
    console.log('   ✅ products aggiornata');

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_products_featured
      ON products(is_featured, featured_order)
      WHERE is_featured = TRUE
    `);
    console.log('   ✅ Indice featured');

    // 2. FORNITORI: logo + home
    console.log('2. Aggiungo colonne a suppliers...');
    await pool.query(`
      ALTER TABLE suppliers
        ADD COLUMN IF NOT EXISTS logo_url VARCHAR(500),
        ADD COLUMN IF NOT EXISTS show_on_homepage BOOLEAN DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS homepage_order INTEGER DEFAULT 0
    `);
    console.log('   ✅ suppliers aggiornata');

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_suppliers_homepage
      ON suppliers(show_on_homepage, homepage_order)
      WHERE show_on_homepage = TRUE
    `);
    console.log('   ✅ Indice suppliers');

    // 3. TABELLA SLIDES
    console.log('3. Creo tabella homepage_slides...');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS homepage_slides (
        id SERIAL PRIMARY KEY,
        title VARCHAR(255),
        image_url VARCHAR(500) NOT NULL,
        link_url VARCHAR(500),
        slide_order INTEGER DEFAULT 0,
        is_active BOOLEAN DEFAULT TRUE,
        created_by INTEGER,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW(),
        deleted_at TIMESTAMP
      )
    `);
    console.log('   ✅ homepage_slides creata');

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_slides_active
      ON homepage_slides(slide_order)
      WHERE is_active = TRUE AND deleted_at IS NULL
    `);
    console.log('   ✅ Indice slides');

    // 4. VERIFICA
    console.log('\n=== VERIFICA ===');

    const prodCols = await pool.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_name = 'products'
        AND column_name IN ('is_featured', 'featured_order')
    `);
    console.log('Colonne products:');
    console.table(prodCols.rows);

    const supCols = await pool.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_name = 'suppliers'
        AND column_name IN ('logo_url', 'show_on_homepage', 'homepage_order')
    `);
    console.log('Colonne suppliers:');
    console.table(supCols.rows);

    const tables = await pool.query(`
      SELECT table_name FROM information_schema.tables
      WHERE table_name = 'homepage_slides'
    `);
    console.log('Tabella slides:');
    console.table(tables.rows);

    console.log('\n🎉 Migration completata!');
    process.exit(0);
  } catch (e) {
    console.error('❌ ERRORE:', e.message);
    console.error('  Detail:', e.detail);
    process.exit(1);
  }
})();