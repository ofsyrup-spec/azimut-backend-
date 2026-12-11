import { read } from "@sigma/dbase/inline";

const records = read("C:/wwwroot/catalogo-backend/import/dbf/VENDITA.DBF", "cp1252");

console.log("Totale record:", records.length);
console.log("Campi:", Object.keys(records[0] || {}));
console.log("Primi 5 record:");
records.slice(0, 5).forEach((r, i) => console.log(`#${i}`, r));