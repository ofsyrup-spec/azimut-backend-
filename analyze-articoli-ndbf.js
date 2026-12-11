// analyze-articoli-ndbf.js
const dbfModule = require('node-dbf');
const path = require('path');

const filePath = path.join(__dirname, 'import', 'dbf', 'ARTICOLI.DBF');
console.log(`📄 Lettura: ${filePath}\n`);

// La classe è in .default (esportazione ES module)
const Parser = dbfModule.default || dbfModule;

if (typeof Parser !== 'function') {
  console.error('❌ Parser non trovato. Tipo:', typeof Parser);
  console.error('Chiavi:', Object.keys(dbfModule));
  process.exit(1);
}

const parser = new Parser(filePath);

let count = 0;
const records = [];

parser.on('header', (header) => {
  console.log('=== HEADER ===');
  console.log('Record totali:', header.numberOfRecords);
  console.log('Campi:', header.fields.length);
  console.log('');
  console.log('=== CAMPI ===');
  for (const f of header.fields) {
    console.log(`  - ${f.name.padEnd(15)} ${f.dataType} (len: ${f.fieldLength}${f.decimalCount ? ', dec: ' + f.decimalCount : ''})`);
  }
  console.log('');
});

parser.on('record', (record) => {
  count++;
  if (count <= 5) records.push(record);
});

parser.on('end', () => {
  console.log(`\n=== TOTALE RECORD LETTI: ${count} ===\n`);
  console.log('=== PRIME 5 RIGHE ===');
  for (const r of records) {
    console.log(JSON.stringify(r).substring(0, 500));
    console.log('');
  }
  process.exit(0);
});

parser.on('error', (err) => {
  console.error('❌ ERRORE:', err.message);
  process.exit(1);
});

parser.parse();