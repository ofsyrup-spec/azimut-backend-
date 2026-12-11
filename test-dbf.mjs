import { read } from "@sigma/dbase/inline";

const DBF_PATH = "C:/wwwroot/catalogo-backend/import/dbf/ELEMENTI.DBF";
const ENCODING = "cp1252"; // se i caratteri sono strani, prova "cp850"

const records = read(DBF_PATH, ENCODING);

console.log(`File: ${DBF_PATH}`);
console.log(`Totale record: ${records.length}`);
console.log("Campi del primo record:");
console.log(Object.keys(records[0] || {}));
console.log("Primo record completo:");
console.log(records[0]);