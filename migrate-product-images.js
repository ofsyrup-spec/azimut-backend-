const pool = require('./database');

(async () => {
  try {
    console.log('=== MIGRATION PRODUCT IMAGES ===\n');

    // 1. Tabella product_images (senza "ordine" — è parola riservata)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS product_images (
        id SERIAL PRIMARY KEY,
        product_id INTEGER REFERENCES products(id) ON DELETE CASCADE,
        url VARCHAR(500) NOT NULL,
        alt_text VARCHAR(200),
        position INTEGER DEFAULT 0,
        is_primary BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    console.log('✅ product_images creata');

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_product_images_product
      ON product_images(product_id, position)
    `);
    console.log('✅ Indice product_images creato');

    // 2. Verifica
    const cols = await pool.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_name = 'product_images'
      ORDER BY ordinal_position
    `);
    console.log('\nColonne product_images:');
    console.table(cols.rows);

    console.log('\n🎉 Migration completata!');
    process.exit(0);
  } catch (e) {
    console.error('❌ ERRORE:', e.message);
    process.exit(1);
  }
})();