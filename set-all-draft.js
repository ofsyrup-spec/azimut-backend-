// set-all-draft.js
const pool = require('./database');

(async () => {
  try {
    console.log('=== METTI TUTTI GLI ARTICOLI IN BOZZA ===\n');

    const count = await pool.query(`
      SELECT COUNT(*) AS total FROM products
      WHERE deleted_at IS NULL AND is_published = TRUE
    `);
    console.log(`Articoli attualmente pubblicati: ${count.rows[0].total}`);

    const r = await pool.query(`
      UPDATE products SET
        is_published = FALSE,
        published_at = NULL,
        updated_at = NOW()
      WHERE deleted_at IS NULL AND is_published = TRUE
      RETURNING id
    `);

    console.log(`✅ ${r.rowCount} articoli messi in bozza`);

    const verify = await pool.query(`
      SELECT
        COUNT(*) AS totale,
        COUNT(*) FILTER (WHERE is_published = TRUE) AS pubblicati,
        COUNT(*) FILTER (WHERE is_published = FALSE) AS bozze
      FROM products
      WHERE deleted_at IS NULL
    `);
    console.log('\n=== VERIFICA ===');
    console.table(verify.rows);

    process.exit(0);
  } catch (e) {
    console.error('❌ ERRORE:', e.message);
    process.exit(1);
  }
})();