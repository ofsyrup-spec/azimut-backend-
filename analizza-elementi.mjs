import { read } from "@sigma/dbase/inline";

const records = read("C:/wwwroot/catalogo-backend/import/dbf/ELEMENTI.DBF", "cp1252");

const campi = Object.keys(records[0]);
const stats = {};
for (const c of campi) stats[c] = 0;

for (const r of records) {
  for (const c of campi) {
    const v = r[c];
    if (v !== null && v !== undefined && v !== "" && v !== 0) stats[c]++;
  }
}

console.log("Record totali:", records.length);
console.log("\nDistribuzione campi (quanti record valorizzati):");
console.table(stats);

console.log("\nPrimi 5 record:");
records.slice(0, 5).forEach((r, i) => console.log(`#${i}`, r));