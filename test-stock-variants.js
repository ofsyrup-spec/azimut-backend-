const pool = require('./database');

(async () => {
  try {
    const prod = await pool.query('SELECT id, name FROM products ORDER BY id DESC LIMIT 1');
    const productId = prod.rows[0].id;
    console.log('Prodotto:', prod.rows[0]);

    const variants = await pool.query(`
      SELECT v.id, v.variant_label, v.sku, v.price_net, v.price_gross,
             i.id AS inv_id, i.quantity, i.min_stock, i.max_stock
      FROM product_variants v
      LEFT JOIN inventory_by_variant i ON i.variant_id = v.id
      WHERE v.product_id = $1
      ORDER BY v.id
    `, [productId]);
    console.log('\n=== VARIANTI + INVENTARIO ===');
    console.table(variants.rows);

    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();