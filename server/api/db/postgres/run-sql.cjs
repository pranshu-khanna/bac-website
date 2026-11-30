#!/usr/bin/env node
/** Run a .sql file against the configured database:  node run-sql.cjs <file.sql>  (uses PG* env vars) */
const fs = require("node:fs");
const { db, close } = require("../pg");

(async () => {
  const file = process.argv[2];
  if (!file) throw new Error("usage: run-sql.cjs <file.sql>");
  await db.exec(fs.readFileSync(file, "utf8"));
  const who = await db.ping();
  console.log(`applied ${file} on ${who.db} as ${who.usr}`);
  await close();
})().catch(async (e) => {
  console.error("FAILED:", e.message);
  await close();
  process.exit(1);
});
