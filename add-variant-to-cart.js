const pool = require('./database');

(async () => {
  try {
    console.log('Aggiungo colonna variant_id a cart_items...');

    // 1. Aggiungi la colonna
    await pool.query(`
      ALTER TABLE cart_items
      ADD COLUMN IF NOT EXISTS variant_id INTEGER
      REFERENCES product_variants(id) ON DELETE CASCADE
    `);
    console.log('✅ Colonna variant_id aggiunta');

    // 2. Crea indice
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_cart_items_variant
      ON cart_items(variant_id)
    `);
    console.log('✅ Indice creato');

    // 3. Verifica
    const r = await pool.query(`
      SELECT column_name, data_type, is_nullable
      FROM information_schema.columns
      WHERE table_name = 'cart_items'
      ORDER BY ordinal_position
    `);
    console.log('\n=== Colonne cart_items ===');
    console.table(r.rows);

    process.exit(0);
  } catch (e) {
    console.error('❌ ERRORE:', e.message);
    process.exit(1);
  }
})();