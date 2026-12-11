// analyze-dbf.js
// Legge la struttura dei file DBF di GoldOK
const { DBFFile } = require('dbffile');
const path = require('path');

const DBF_DIR = path.join(__dirname, 'import', 'dbf');

// File da analizzare
const FILES = [
  'ARTICOLI.DBF',
  'CLIENTI.DBF',
  'FORNITOR.DBF',
  'CATEGOR.DBF',
  'AGENTI.DBF',
  'VENDITE.DBF',
  'ACQUISTI.DBF',
  'TIPMERCE.DBF',
  'VETTORI.DBF',
];

(async () => {
  console.log('');
  console.log('═══════════════════════════════════════════════');
  console.log('   ANALISI STRUTTURA FILE DBF');
  console.log('═══════════════════════════════════════════════');
  console.log('');

  for (const nomeFile of FILES) {
    const fullPath = path.join(DBF_DIR, nomeFile);

    try {
      const dbf = await DBFFile.open(fullPath);
      console.log(`📄 ${nomeFile}`);
      console.log(`   Record totali: ${dbf.recordCount}`);
      console.log(`   Campi (${dbf.fields.length}):`);
      for (const f of dbf.fields) {
        console.log(`   - ${f.name.padEnd(15)} ${f.type.padEnd(3)} (len: ${f.size}${f.decimalPlaces ? ', dec: ' + f.decimalPlaces : ''})`);
      }

      // Leggi prime 3 righe come esempio
      const rows = await dbf.readRecords(3);
      console.log('   Prime 3 righe:');
      for (const r of rows) {
        console.log('   ', JSON.stringify(r).substring(0, 200));
      }
      console.log('');
    } catch (e) {
      console.log(`❌ ${nomeFile}: ${e.message}`);
      console.log('');
    }
  }

  console.log('🎉 Analisi completata!');
  process.exit(0);
})();