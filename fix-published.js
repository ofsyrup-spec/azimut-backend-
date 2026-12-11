const pool = require('./database');

(async () => {
  try {
    const r = await pool.query(`
      UPDATE products SET
        is_published = TRUE,
        needs_completion = FALSE
      WHERE code LIKE 'TEST-%' OR code LIKE 'PRD-%' OR code LIKE 'GEN-%'
      RETURNING id, code, is_published, needs_completion
    `);
    console.log('✅ Aggiornati:', r.rowCount);
    console.table(r.rows);
    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    process.exit(1);
  }
})();