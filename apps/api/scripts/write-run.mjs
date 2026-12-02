import initSqlJs from "sql.js";
import { closeSync, fsyncSync, openSync, renameSync, writeFileSync } from "node:fs";

const path = process.argv[2];
if (!path) process.exit(2);
const SQL = await initSqlJs();
const db = new SQL.Database();
db.run("CREATE TABLE runs (id TEXT PRIMARY KEY, state TEXT NOT NULL)");
db.run("INSERT INTO runs (id, state) VALUES ('r1', 'understanding')");
const bytes = db.export();
const tmp = `${path}.tmp`;
const fd = openSync(tmp, "w");
try {
  writeFileSync(fd, bytes);
  fsyncSync(fd);
} finally {
  closeSync(fd);
}
renameSync(tmp, path);
process.stdout.write("persisted\n");
if (process.argv[3] === "--hold") setInterval(() => {}, 1_000);
