/**
 * Seed / upsert default Logging button catalog into enr_log_button_config.
 *   node server/api/db/seed_log_buttons.js
 */
const { getDb } = require("./database");
const { ensureLoggingTables, DEFAULT_LOG_BUTTONS } = require("../services/enrichmentLogging");

function main() {
  ensureLoggingTables();
  const db = getDb();
  const upsert = db.prepare(`
    INSERT INTO enr_log_button_config (button_key, button_name, path, log_to_db, log_to_s3, sort_order)
    VALUES (?, ?, ?, 0, 0, ?)
    ON CONFLICT(button_key) DO UPDATE SET
      button_name = excluded.button_name,
      path = excluded.path,
      sort_order = excluded.sort_order,
      updated_at = datetime('now')
  `);
  const tx = db.transaction(() => {
    DEFAULT_LOG_BUTTONS.forEach((b, i) => {
      upsert.run(b.key, b.name, b.path || "", i);
    });
  });
  tx();
  const n = db.prepare(`SELECT COUNT(*) AS n FROM enr_log_button_config`).get().n;
  console.log(`Log buttons ready: ${n}`);
}

main();
