const pool = require('./database');

(async () => {
  try {
    console.log('=== CHECK ARTICOLI TEST ===\n');

    const all = await pool.query(`
      SELECT id, code, name, category_id, brand, base_price, is_active, deleted_at
      FROM products
      ORDER BY id DESC
      LIMIT 20
    `);

    console.log('Ultimi 20 articoli nel DB:');
    console.table(all.rows);

    console.log('\n--- Articoli TEST-* ---');
    const test = await pool.query(`
      SELECT id, code, name, category_id, brand, base_price, is_active, deleted_at
      FROM products
      WHERE code LIKE 'TEST-%'
    `);
    console.table(test.rows);

    console.log('\n--- Categorie ---');
    const cats = await pool.query('SELECT id, name FROM categories ORDER BY id');
    console.table(cats.rows);

    console.log('\n--- Inventory per TEST-* ---');
    const inv = await pool.query(`
      SELECT i.product_id, p.code, i.quantity
      FROM inventory i
      JOIN products p ON p.id = i.product_id
      WHERE p.code LIKE 'TEST-%'
    `);
    console.table(inv.rows);

    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();