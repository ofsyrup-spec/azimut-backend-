const pool = require('./database');
(async () => {
  const r = await pool.query(`
    SELECT key, value FROM settings
    WHERE key ILIKE '%company%' OR key ILIKE '%azienda%'
       OR key ILIKE '%vat%' OR key ILIKE '%address%'
       OR key ILIKE '%email%' OR key ILIKE '%phone%'
       OR key ILIKE '%fiscal%' OR key ILIKE '%logo%'
    ORDER BY key
  `);
  console.log('=== SETTINGS AZIENDA ===');
  console.table(r.rows);
  process.exit(0);
})();