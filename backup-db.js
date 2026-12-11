const pool = require('./database');
const fs = require('fs');

(async () => {
  try {
    console.log('=== BACKUP DATABASE ===\n');

    const date = new Date().toISOString().split('T')[0];
    const filepath = `C:/backup/catalogo-${date}.sql`;

    if (!fs.existsSync('C:/backup')) fs.mkdirSync('C:/backup', { recursive: true });

    let output = `-- Backup CATALOGO ${new Date().toISOString()}\n\n`;

    const tables = await pool.query(`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name
    `);

    console.log(`Trovate ${tables.rowCount} tabelle\n`);

    for (const t of tables.rows) {
      const tableName = t.table_name;

      output += `-- ============================================\n`;
      output += `-- Tabella: ${tableName}\n`;
      output += `-- ============================================\n\n`;

      const data = await pool.query(`SELECT * FROM ${tableName}`);

      if (data.rowCount === 0) {
        console.log(`  ${tableName}: (vuota)`);
        output += `-- (vuota)\n\n`;
        continue;
      }

      console.log(`  ${tableName}: ${data.rowCount} righe`);

      for (const row of data.rows) {
        const cols = Object.keys(row);
        const vals = cols.map((c) => {
          const v = row[c];
          if (v === null || v === undefined) return 'NULL';
          if (typeof v === 'number') return v;
          if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
          if (v instanceof Date) return `'${v.toISOString()}'`;
          if (Array.isArray(v)) return `'${JSON.stringify(v).replace(/'/g, "''")}'`;
          return `'${String(v).replace(/'/g, "''")}'`;
        });
        output += `INSERT INTO ${tableName} (${cols.join(', ')}) VALUES (${vals.join(', ')});\n`;
      }
      output += `\n`;
    }

    fs.writeFileSync(filepath, output, 'utf8');

    const size = (fs.statSync(filepath).size / 1024).toFixed(1);
    console.log(`\n✅ Backup salvato in: ${filepath}`);
    console.log(`   Dimensione: ${size} KB`);

    process.exit(0);
  } catch (e) {
    console.error('❌ ERRORE:', e.message);
    process.exit(1);
  }
})();