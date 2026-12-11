// importa-articoli.js
const XLSX = require('xlsx');
const pool = require('./database');

const filePath = 'C:\\Users\\Utente\\Desktop\\AR141126.XLS';

async function importa() {
  console.log('📂 Lettura del file Excel...');
  
  const workbook = XLSX.readFile(filePath);
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  
  // Converti in array di righe
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
  
  // Trova la riga di intestazione (quella con "CODICE")
  let headerIndex = -1;
  for (let i = 0; i < rows.length; i++) {
    const rowStr = rows[i].map(c => String(c).toUpperCase()).join('|');
    if (rowStr.includes('CODICE') && rowStr.includes('ARTICOLO')) {
      headerIndex = i;
      break;
    }
  }
  
  if (headerIndex === -1) {
    console.error('❌ Intestazione non trovata nel file Excel!');
    process.exit(1);
  }
  
  console.log(`✅ Intestazione trovata alla riga ${headerIndex + 1}`);
  console.log('📋 Colonne:', rows[headerIndex]);
  
  const prodotti = [];
  let scartati = 0;
  
  for (let i = headerIndex + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length === 0) continue;
    
    // Estrai i valori
    const codiceRaw = String(row[0] || '').trim();
    const nome = String(row[1] || '').trim();
    const prezzoRaw = String(row[2] || '0').trim();
    const categoriaNome = String(row[5] || '').trim();
    
    if (!codiceRaw || !nome) {
      scartati++;
      continue;
    }
    
    // Pulisci codice: rimuove apice iniziale e spazi
    const codice = codiceRaw.replace(/^'/, '').replace(/\s+/g, '').trim();
    
    // Pulisci prezzo: gestisce sia virgola che punto come separatore decimale
    let prezzoStr = prezzoRaw.replace(/\s/g, '');
    // Se ha sia punto che virgola, la virgola è il decimale (formato italiano)
    if (prezzoStr.includes(',') && prezzoStr.includes('.')) {
      prezzoStr = prezzoStr.replace(/\./g, '').replace(',', '.');
    } else if (prezzoStr.includes(',')) {
      prezzoStr = prezzoStr.replace(',', '.');
    }
    const prezzo = parseFloat(prezzoStr) || 0;
    
    prodotti.push({ codice, nome, prezzo, categoriaNome });
  }
  
  console.log(`\n📦 Prodotti validi: ${prodotti.length}`);
  console.log(`🗑️ Righe scartate: ${scartati}`);
  console.log('\n🚀 Inizio importazione...\n');
  
  let inseriti = 0;
  let errori = 0;
  
  for (const p of prodotti) {
    try {
      // 1. Trova o crea la categoria
      let categoryId = null;
      if (p.categoriaNome) {
        const catRes = await pool.query(
          'SELECT id FROM categories WHERE LOWER(name) = LOWER($1)',
          [p.categoriaNome]
        );
        if (catRes.rowCount > 0) {
          categoryId = catRes.rows[0].id;
        } else {
          const newCat = await pool.query(
            'INSERT INTO categories (name) VALUES ($1) RETURNING id',
            [p.categoriaNome]
          );
          categoryId = newCat.rows[0].id;
          console.log(`   + Nuova categoria creata: ${p.categoriaNome}`);
        }
      }
      
      // 2. Inserisci il prodotto
      await pool.query(`
        INSERT INTO products (
          code, name, base_price, category_id, category,
          is_published, is_active, vat_rate, unit
        ) VALUES ($1, $2, $3, $4, $5, false, true, 22, 'pz')
      `, [p.codice, p.nome, p.prezzo, categoryId, p.categoriaNome]);
      
      inseriti++;
      if (inseriti % 100 === 0) console.log(`⏳ Inseriti ${inseriti}/${prodotti.length}...`);
      
    } catch (err) {
      console.error(`❌ Errore su codice ${p.codice}:`, err.message);
      errori++;
    }
  }
  
  console.log(`\n═══════════════════════════════════════`);
  console.log(`✅ IMPORTAZIONE COMPLETATA`);
  console.log(`   Prodotti inseriti: ${inseriti}`);
  console.log(`   Errori: ${errori}`);
  console.log(`═══════════════════════════════════════`);
  
  await pool.end();
  process.exit(0);
}

importa().catch(err => {
  console.error('❌ Errore fatale:', err);
  process.exit(1);
});