// correggi-prezzi.js
const XLSX = require('xlsx');
const pool = require('./database');

const filePath = 'C:\\Users\\Utente\\Desktop\\AR141126.XLS';

async function correggi() {
  console.log('📂 Lettura del file Excel come testo...');
  
  const workbook = XLSX.readFile(filePath, { cellText: true, cellDates: false, raw: false });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  
  // Leggi come array di righe, ma FORZANDO il testo (raw: false)
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false });
  
  // Trova l'intestazione
  let headerIndex = -1;
  for (let i = 0; i < rows.length; i++) {
    const rowStr = rows[i].map(c => String(c).toUpperCase()).join('|');
    if (rowStr.includes('CODICE') && rowStr.includes('ARTICOLO')) {
      headerIndex = i;
      break;
    }
  }
  
  if (headerIndex === -1) {
    console.error('❌ Intestazione non trovata!');
    process.exit(1);
  }
  
  console.log(`✅ Intestazione trovata alla riga ${headerIndex + 1}`);
  
  let aggiornati = 0;
  let nonTrovati = 0;
  let errori = 0;
  let esempi = [];
  
  for (let i = headerIndex + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length === 0) continue;
    
    const codiceRaw = String(row[0] || '').trim();
    const prezzoRaw = String(row[2] || '0').trim();
    
    if (!codiceRaw) continue;
    
    const codice = codiceRaw.replace(/^'/, '').replace(/\s+/g, '').trim();
    
    // Il valore ora è una stringa, es: "25,600" o "233,520"
    // Dobbiamo interpretarla come formato italiano:
    // - Se c'è una virgola, è il separatore decimale
    // - Il punto è il separatore delle migliaia (da rimuovere)
    
    let prezzoStr = prezzoRaw.replace(/\s/g, '');
    
    // Rimuovi eventuali punti (migliaia)
    prezzoStr = prezzoStr.replace(/\./g, '');
    
    // Sostituisci la virgola con il punto (decimale)
    prezzoStr = prezzoStr.replace(',', '.');
    
    const prezzo = parseFloat(prezzoStr) || 0;
    
    // Salva un esempio per debug
    if (esempi.length < 5 && prezzo > 0) {
      esempi.push(`   ${codice}: "${prezzoRaw}" → ${prezzo.toFixed(2)}`);
    }
    
    try {
      const res = await pool.query(
        'UPDATE products SET base_price = $1 WHERE code = $2 RETURNING code',
        [prezzo, codice]
      );
      
      if (res.rowCount > 0) {
        aggiornati++;
        if (aggiornati % 100 === 0) console.log(`⏳ Aggiornati ${aggiornati}...`);
      } else {
        nonTrovati++;
      }
    } catch (err) {
      console.error(`❌ Errore su ${codice}:`, err.message);
      errori++;
    }
  }
  
  console.log(`\n📋 Esempi di conversione:`);
  esempi.forEach(e => console.log(e));
  
  console.log(`\n═══════════════════════════════════════`);
  console.log(`✅ CORREZIONE COMPLETATA`);
  console.log(`   Prezzi aggiornati: ${aggiornati}`);
  console.log(`   Non trovati: ${nonTrovati}`);
  console.log(`   Errori: ${errori}`);
  console.log(`═══════════════════════════════════════`);
  
  await pool.end();
  process.exit(0);
}

correggi().catch(err => {
  console.error('❌ Errore fatale:', err);
  process.exit(1);
});