import initSqlJs from "sql.js";
import { readFileSync } from "node:fs";

const SQL = await initSqlJs();
const db = new SQL.Database(readFileSync(process.argv[2]));
const rows = db.exec("SELECT state FROM runs");
process.stdout.write(JSON.stringify(rows[0]?.values ?? []));
