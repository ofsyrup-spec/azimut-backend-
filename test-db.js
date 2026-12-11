const pool = require('./database');

(async () => {
  try {
    // 1) Nomi delle colonne della tabella products
    const cols = await pool.query(`
      SELECT column_name, data_type
      FROM information_schema.columns
      WHERE table_name = 'products'
      ORDER BY ordinal_position
    `);
    console.log('\n=== COLONNE TABELLA products ===');
    console.table(cols.rows);

    // 2) Ultimi 5 prodotti
    const prods = await pool.query(`
      SELECT * FROM products ORDER BY id DESC LIMIT 5
    `);
    console.log('\n=== ULTIMI 5 PRODOTTI ===');
    console.dir(prods.rows, { depth: null });

    process.exit(0);
  } catch (err) {
    console.error('ERRORE:', err.message);
    process.exit(1);
  }
})();