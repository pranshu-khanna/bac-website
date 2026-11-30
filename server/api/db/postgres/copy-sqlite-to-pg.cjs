#!/usr/bin/env node
/**
 * One-time (re-runnable) copy of every row from the local SQLite file into Aurora PostgreSQL.
 *
 *   PGHOST=<writer-endpoint> PGUSER=postgres PGDATABASE=bac_web AWS_REGION=us-east-2 \
 *     node server/api/db/postgres/copy-sqlite-to-pg.cjs [--keep-existing]
 *
 * - Needs an admin user (it TRUNCATEs the target tables first unless --keep-existing is used,
 *   in which case it aborts if any table is not empty).
 * - Runs in ONE transaction: either everything is copied or nothing changes.
 * - Rows SQLite itself flags as orphans (PRAGMA foreign_key_check) are skipped and listed.
 * - Keeps the original ids, then moves every identity sequence past the highest id.
 */
const path = require("node:path");
const Database = require("better-sqlite3");
const { tx, close } = require("../pg");

const SQLITE_PATH = process.env.AUTH_DB_PATH || path.join(__dirname, "../../data/auth.sqlite");

// Parents before children.
const ORDER = [
  "users", "sessions", "password_resets", "oauth_states",
  "enr_settings", "enr_admin_setting", "enr_log_button_config", "enr_action_logs",
  "enr_skill_levels", "enr_locations", "enr_sections", "enr_media", "enr_coaches",
  "enr_offerings", "enr_offering_grades", "enr_offering_skill_levels", "enr_offering_coaches",
  "enr_schedules", "enr_schedule_dates", "enr_schedule_exceptions",
  "enr_camp_sessions", "enr_camp_session_slots", "enr_club_table_rows", "enr_club_special_events",
  "enr_section_points", "enr_section_free_events",
  "enr_pages", "enr_page_paragraphs", "enr_page_points", "enr_page_faqs",
  "enr_calendar_occurrences",
  "bac_child_account", "bac_parent_account", "bac_child_enr_registration", "bac_payment",
];

function convert(type, v) {
  if (v == null) return null;
  if (type === "boolean") return v === 1 || v === "1" || v === true;
  if (type === "timestamp with time zone") {
    const s = String(v);
    return /[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s.replace(" ", "T")}Z`; // SQLite stored UTC
  }
  return v;
}

(async () => {
  const keep = process.argv.includes("--keep-existing");
  const lite = new Database(SQLITE_PATH, { readonly: true });
  const sqliteTables = lite
    .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`)
    .all()
    .map((r) => r.name);
  const missing = sqliteTables.filter((t) => !ORDER.includes(t));
  if (missing.length) throw new Error(`Tables not in copy order: ${missing.join(", ")}`);

  const orphanKeys = new Set(
    lite.prepare("PRAGMA foreign_key_check").all().map((o) => `${o.table}#${o.rowid}`),
  );

  const report = await tx(async (t) => {
    const lines = [];
    const cols = {};
    for (const table of ORDER) {
      const rs = await t.rows(
        `SELECT column_name, data_type FROM information_schema.columns
         WHERE table_schema = current_schema() AND table_name = ? ORDER BY ordinal_position`,
        [table],
      );
      if (!rs.length) throw new Error(`Target table missing: ${table}. Load schema.sql first.`);
      cols[table] = rs;
    }

    if (keep) {
      for (const table of ORDER) {
        const n = (await t.row(`SELECT COUNT(*)::int AS n FROM ${table}`)).n;
        if (n) throw new Error(`${table} already has ${n} rows (omit --keep-existing to replace).`);
      }
    } else {
      await t.exec(`TRUNCATE ${ORDER.join(", ")} RESTART IDENTITY CASCADE`);
    }

    const skipped = [];
    for (const table of ORDER) {
      const names = cols[table].map((c) => c.column_name);
      const types = Object.fromEntries(cols[table].map((c) => [c.column_name, c.data_type]));
      const hasRowid = !lite.prepare(`SELECT sql FROM sqlite_master WHERE name = ?`).get(table)?.sql
        ?.includes("WITHOUT ROWID");
      const all = lite
        .prepare(`SELECT ${hasRowid ? "rowid AS __rowid," : ""} * FROM ${table}`)
        .all();
      const rows = all.filter((r) => {
        if (orphanKeys.has(`${table}#${r.__rowid}`)) {
          skipped.push(`${table} rowid=${r.__rowid} (id=${r.id ?? r.token ?? "?"})`);
          return false;
        }
        return true;
      });

      const chunk = Math.max(1, Math.min(200, Math.floor(60000 / names.length)));
      for (let i = 0; i < rows.length; i += chunk) {
        const part = rows.slice(i, i + chunk);
        const values = [];
        const tuples = part.map((r) => {
          const ph = names.map((c) => {
            values.push(convert(types[c], r[c]));
            return "?";
          });
          return `(${ph.join(", ")})`;
        });
        await t.query(`INSERT INTO ${table} (${names.join(", ")}) VALUES ${tuples.join(", ")}`, values);
      }
      const n = (await t.row(`SELECT COUNT(*)::int AS n FROM ${table}`)).n;
      if (n !== rows.length) throw new Error(`${table}: expected ${rows.length} rows, found ${n}`);
      lines.push(`${table}=${n}`);
    }

    // Move identity sequences past the copied ids.
    await t.exec(`
      DO $$
      DECLARE tbl TEXT;
      BEGIN
        FOR tbl IN
          SELECT c.table_name FROM information_schema.columns c
          WHERE c.table_schema = current_schema() AND c.column_name = 'id' AND c.is_identity = 'YES'
        LOOP
          EXECUTE format(
            'SELECT setval(pg_get_serial_sequence(%L, ''id''), COALESCE((SELECT MAX(id) FROM %I), 0) + 1, false)',
            tbl, tbl);
        END LOOP;
      END $$;`);
    return { lines, skipped };
  });

  console.log("copied:", report.lines.join(" "));
  console.log(`skipped orphans (${report.skipped.length}):`, report.skipped.join("; ") || "none");
  await close();
})().catch(async (e) => {
  console.error("FAILED (nothing was changed):", e.message);
  await close();
  process.exit(1);
});
