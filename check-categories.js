const pool = require('./database');
(async () => {
  try {
    const cats = await pool.query(`
      SELECT id, name, parent_id, is_active
      FROM categories
      ORDER BY parent_id NULLS FIRST, name
    `);
    console.log('=== CATEGORIE ===');
    console.table(cats.rows);

    const parents = cats.rows.filter(c => !c.parent_id);
    const children = cats.rows.filter(c => c.parent_id);
    console.log(`\nCategorie padre: ${parents.length}`);
    console.log(`Sottocategorie: ${children.length}`);

    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();