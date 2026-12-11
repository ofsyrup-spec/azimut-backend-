import * as XLSX from 'xlsx';
import { readFileSync } from 'fs'; // Importa fs

const filePath = 'C:/wwwroot/catalogo-backend/import/fatture_dettaglio.xlsx';

// 1. Leggi il file come Buffer
const fileBuffer = readFileSync(filePath);

// 2. Passa il buffer a XLSX.read (invece di readFile)
const workbook = XLSX.read(fileBuffer);

const sheetName = workbook.SheetNames[0];
const worksheet = workbook.Sheets[sheetName];

const data = XLSX.utils.sheet_to_json(worksheet, { header: 1 });

console.log("Totale righe lette:", data.length);
console.log("\nPrime 20 righe:");
for (let i = 0; i < Math.min(20, data.length); i++) {
  console.log(`Riga ${i}:`, JSON.stringify(data[i]));
}