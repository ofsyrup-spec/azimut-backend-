const pool = require('./database');

(async () => {
  try {
    const all = await pool.query(`
      SELECT id, code, name, is_active, is_published, needs_completion, deleted_at
      FROM products
      ORDER BY id DESC
      LIMIT 20
    `);
    console.log('=== TUTTI I PRODOTTI (anche cancellati) ===');
    console.table(all.rows);

    const tot = await pool.query('SELECT COUNT(*) AS tot FROM products');
    const attivi = await pool.query('SELECT COUNT(*) AS tot FROM products WHERE deleted_at IS NULL');
    const pubblicati = await pool.query('SELECT COUNT(*) AS tot FROM products WHERE deleted_at IS NULL AND is_published = TRUE');
    const completi = await pool.query('SELECT COUNT(*) AS tot FROM products WHERE deleted_at IS NULL AND is_published = TRUE AND needs_completion = FALSE');

    console.log('\n=== CONTEGGI ===');
    console.log('Totale prodotti:', tot.rows[0].tot);
    console.log('Non cestinati (deleted_at IS NULL):', attivi.rows[0].tot);
    console.log('Pubblicati (is_published = TRUE):', pubblicati.rows[0].tot);
    console.log('Visibili nel catalogo:', completi.rows[0].tot);

    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();