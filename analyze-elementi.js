// analyze-elementi.js
const { DBFFile } = require('dbffile');
const path = require('path');

const FILES = ['ELEMENTI.DBF', 'BANCO.DBF', 'ARTICOLO.DBF'];

(async () => {
  for (const nomeFile of FILES) {
    const fullPath = path.join(__dirname, 'import', 'dbf', nomeFile);
    try {
      const dbf = await DBFFile.open(fullPath);
      console.log(`\n═══════════════════════════════════════════════`);
      console.log(`   📄 ${nomeFile} — ${dbf.recordCount} record`);
      console.log(`═══════════════════════════════════════════════`);
      console.log(`Campi (${dbf.fields.length}):`);
      for (const f of dbf.fields) {
        console.log(`  - ${f.name.padEnd(15)} ${f.type.padEnd(3)} (len: ${f.size}${f.decimalPlaces ? ', dec: ' + f.decimalPlaces : ''})`);
      }
      const rows = await dbf.readRecords(5);
      console.log('\nPrime 5 righe:');
      for (const r of rows) {
        console.log(' ', JSON.stringify(r).substring(0, 400));
      }
    } catch (e) {
      console.log(`❌ ${nomeFile}: ${e.message}`);
    }
  }
  process.exit(0);
})();
