const pool = require('./database');
(async () => {
  const r = await pool.query(`
    SELECT id, product_id, url, is_primary
    FROM product_images
    ORDER BY id DESC
    LIMIT 10
  `);
  console.log('=== ULTIME 10 FOTO CARICATE ===');
  console.table(r.rows);

  const p = await pool.query(`
    SELECT id, code, name, image_url
    FROM products
    WHERE image_url IS NOT NULL
    ORDER BY id DESC
    LIMIT 5
  `);
  console.log('\n=== ARTICOLI CON image_url ===');
  console.table(p.rows);

  process.exit(0);
})();