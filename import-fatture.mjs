import * as XLSX from 'xlsx';
import { readFileSync } from 'fs';
import pg from 'pg';

const { Client } = pg;

const db = new Client({
  host: 'localhost',
  port: 5432,
  user: 'postgres',
  password: 'catalogo2026',  // <-- SOSTITUISCI
  database: 'CATALOGO'
});

async function main() {
  await db.connect();
  console.log('Connesso a PostgreSQL');

  const filePath = 'C:/wwwroot/catalogo-backend/import/fatture_dettaglio.xlsx';
  const workbook = XLSX.read(readFileSync(filePath));
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const data = XLSX.utils.sheet_to_json(sheet, { header: 1 });

  console.log(`Righe totali nel file: ${data.length}`);

  let importate = 0;
  let saltate = 0;

  // Le righe 0,1,2 sono intestazioni; i dati iniziano dalla riga 3
  for (let i = 3; i < data.length; i++) {
    const row = data[i];
    // Salta righe vuote o malformate
    if (!row || !row[2] || !row[3]) { saltate++; continue; }

    const codiceCliente = String(row[0] || '').trim();
    const cliente = String(row[1] || '').trim();
    const numero = String(row[2]).trim();
    const dataStr = String(row[3]).trim(); // es. "30/12/2022"
    const imponibile = Number(row[4] || 0) / 100;
    const imposta = Number(row[5] || 0) / 100;
    const totale = Number(row[6] || 0) / 100;
    const pagamento = String(row[7] || '').trim();

    // Converte dd/mm/yyyy in yyyy-mm-dd
    const parti = dataStr.split('/');
    if (parti.length !== 3) { saltate++; continue; }
    const dataISO = `${parti[2]}-${parti[1].padStart(2,'0')}-${parti[0].padStart(2,'0')}`;

    // Prova a trovare il client_id esistente dalla tabella clients
    let clientId = null;
    if (cliente) {
      const res = await db.query(
        'SELECT id FROM clients WHERE company_name ILIKE $1 OR ragione_sociale ILIKE $1 LIMIT 1',
        [cliente]
      ).catch(() => ({ rows: [] }));
      if (res.rows.length > 0) clientId = res.rows[0].id;
    }

    try {
      await db.query(
        `INSERT INTO invoices 
          (invoice_number, invoice_date, client_id, client_company, 
           total_taxable, iva_amount, total_gross, notes, status, source)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'emessa', 'goldok_xlsx')
         ON CONFLICT DO NOTHING`,
        [numero, dataISO, clientId, cliente, imponibile, imposta, totale, 
         `Pagamento: ${pagamento} | Cod. cliente: ${codiceCliente}`]
      );
      importate++;
    } catch (err) {
      console.error(`Errore riga ${i} (fattura ${numero}):`, err.message);
      saltate++;
    }
  }

  console.log(`\n✅ Importate: ${importate}`);
  console.log(`⚠️ Saltate: ${saltate}`);
  await db.end();
}

main().catch(err => {
  console.error('Errore fatale:', err);
  process.exit(1);
});