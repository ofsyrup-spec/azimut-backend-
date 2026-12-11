const pool = require('./database');
(async () => {
  const r = await pool.query(`
    UPDATE products p
    SET image_url = pi.url
    FROM product_images pi
    WHERE pi.product_id = p.id
      AND pi.is_primary = TRUE
      AND (p.image_url IS NULL OR p.image_url = '')
    RETURNING p.id, p.code, p.image_url
  `);
  console.log(`✅ Aggiornati ${r.rowCount} articoli:`);
  console.table(r.rows);
  process.exit(0);
})();