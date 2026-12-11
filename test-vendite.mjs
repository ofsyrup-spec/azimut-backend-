import { read } from "@sigma/dbase/inline";

const records = read("C:/wwwroot/catalogo-backend/import/dbf/VENDITE.DBF", "cp1252");

console.log("Totale record:", records.length);
console.log("Campi:", Object.keys(records[0] || {}));
console.log("Primi 3 record:");
records.slice(0, 3).forEach((r, i) => console.log(`#${i}`, r));