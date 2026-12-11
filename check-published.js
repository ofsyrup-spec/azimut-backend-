const pool = require('./database');

(async () => {
  try {
    const r = await pool.query(`
      SELECT id, code, name, is_active, is_published, needs_completion,
             deleted_at, brand_id
      FROM products
      WHERE code LIKE 'TEST-%'
    `);
    console.log('=== TEST-* ===');
    console.table(r.rows);
    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();