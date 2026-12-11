const pool = require('./database');
(async () => {
  try {
    // Assegna categorie ai prodotti esistenti
    const assignments = [
      { product_id: 10, category_id: 1 },  // wefG → Cerchi
      { product_id: 9, category_id: 6 },   // gdfhe → Filtri
      { product_id: 8, category_id: 1 },   // cerchio prova → Cerchi
      { product_id: 6, category_id: 3 },   // coppa → Freni
      { product_id: 5, category_id: 3 },   // co → Freni
    ];

    for (const a of assignments) {
      await pool.query(
        'UPDATE products SET category_id = $1 WHERE id = $2',
        [a.category_id, a.product_id]
      );
      console.log(`✅ Prodotto ${a.product_id} → categoria ${a.category_id}`);
    }

    const r = await pool.query(`
      SELECT p.id, p.name, c.name AS category
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      WHERE p.is_active = TRUE AND p.deleted_at IS NULL
      ORDER BY p.id
    `);
    console.log('\n=== PRODOTTI CON CATEGORIA ===');
    console.table(r.rows);

    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();