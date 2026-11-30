/**
 * Enrichment admin action logging — config + stubbed DB / S3 writers.
 * Column payload shape is intentionally stubbed until product defines fields.
 */
const { getDb } = require("../db/pg");

/** Catalog of loggable buttons (Settings → Logging rows). */
const DEFAULT_LOG_BUTTONS = [
  { key: "publish_enrichment", name: "Publish enrichment", path: "/admin/enrichment/create" },
  { key: "save_draft", name: "Save as draft", path: "/admin/enrichment/create" },
  { key: "cancel_create", name: "Cancel create", path: "/admin/enrichment/create" },
  { key: "save_changes", name: "Save changes (edit)", path: "/admin/enrichment/edit" },
  { key: "discard_changes", name: "Discard changes", path: "/admin/enrichment/edit" },
  { key: "archive_open", name: "Open archive dialog", path: "/admin/enrichment/edit" },
  { key: "archive_confirm", name: "Confirm archive", path: "/admin/enrichment" },
  { key: "archive_cancel", name: "Cancel archive", path: "/admin/enrichment" },
  { key: "list_create", name: "All list · Create enrichment", path: "/admin/enrichment/all" },
  { key: "list_edit", name: "All list · Edit", path: "/admin/enrichment/all" },
  { key: "list_archive", name: "All list · Archive", path: "/admin/enrichment/all" },
  { key: "list_export", name: "All list · Export", path: "/admin/enrichment/all" },
  { key: "archived_restore", name: "Archived · Restore", path: "/admin/enrichment/archived" },
  { key: "archived_duplicate", name: "Archived · Duplicate", path: "/admin/enrichment/archived" },
  { key: "archived_edit", name: "Archived · Edit", path: "/admin/enrichment/archived" },
  { key: "instructor_add", name: "Instructors · Add", path: "/admin/enrichment/instructors" },
  {
    key: "instructor_view_profile",
    name: "Instructors · View profile",
    path: "/admin/enrichment/instructors",
  },
  { key: "instructor_edit", name: "Instructors · Edit", path: "/admin/enrichment/instructors" },
  {
    key: "dashboard_download_enrollments",
    name: "Dashboard · Download enrollments",
    path: "/admin/enrichment",
  },
  {
    key: "dashboard_download_payments",
    name: "Dashboard · Download payments",
    path: "/admin/enrichment",
  },
  { key: "nav_create_afterschool", name: "Nav · Create Afterschool", path: "/admin/enrichment" },
  { key: "nav_create_camp", name: "Nav · Create Camp", path: "/admin/enrichment" },
  { key: "nav_create_club", name: "Nav · Create Club", path: "/admin/enrichment" },
  { key: "nav_create_online", name: "Nav · Create Online", path: "/admin/enrichment" },
  { key: "nav_create_rising_star", name: "Nav · Create Rising Star", path: "/admin/enrichment" },
  { key: "nav_create_special", name: "Nav · Create Special", path: "/admin/enrichment" },
  { key: "nav_create_team", name: "Nav · Create Team", path: "/admin/enrichment" },
  { key: "preview_enrichment", name: "Preview enrichment", path: "/admin/enrichment/create" },
  {
    key: "logging_config_save",
    name: "Settings · Save logging config",
    path: "/admin/enrichment/settings",
  },
  {
    key: "asset_store_save",
    name: "Settings · Save asset store",
    path: "/admin/enrichment/settings",
  },
];

let seedPromise = null;

/**
 * Seed any catalog buttons missing from enr_log_button_config (DML only — the
 * tables are created by db/postgres/schema.sql). Runs once per process;
 * existing toggles are never reset.
 */
async function ensureLoggingTables() {
  if (!seedPromise) {
    seedPromise = (async () => {
      const db = getDb();
      const maxOrder =
        (await db.prepare(`SELECT COALESCE(MAX(sort_order), -1) AS n FROM enr_log_button_config`).get()).n + 1;
      for (const [i, b] of DEFAULT_LOG_BUTTONS.entries()) {
        await db
          .prepare(
            `INSERT INTO enr_log_button_config (button_key, button_name, path, log_to_db, log_to_s3, sort_order)
             VALUES (?, ?, ?, FALSE, FALSE, ?)
             ON CONFLICT (button_key) DO NOTHING`,
          )
          .run(b.key, b.name, b.path || "", maxOrder + i);
      }
    })().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  return seedPromise;
}

async function listLogButtonConfig() {
  await ensureLoggingTables();
  const list = await getDb()
    .prepare(
      `SELECT button_key AS buttonKey, button_name AS buttonName, path,
              log_to_db AS logToDb, log_to_s3 AS logToS3, sort_order AS sortOrder
       FROM enr_log_button_config
       ORDER BY sort_order, id`,
    )
    .all();
  return list.map((r) => ({
      ...r,
      path: r.path || "",
      logToDb: Boolean(r.logToDb),
      logToS3: Boolean(r.logToS3),
    }));
}

async function updateLogButtonConfig(rows = []) {
  await ensureLoggingTables();
  const db = getDb();
  await db.tx(async (t) => {
    const stmt = t.prepare(`
      UPDATE enr_log_button_config
      SET log_to_db = ?, log_to_s3 = ?, updated_at = now()
      WHERE button_key = ?
    `);
    for (const row of rows) {
      if (!row?.buttonKey) continue;
      await stmt.run(Boolean(row.logToDb), Boolean(row.logToS3), row.buttonKey);
    }
  });
  return await listLogButtonConfig();
}

async function getButtonConfig(buttonKey) {
  await ensureLoggingTables();
  const r = await getDb()
    .prepare(
      `SELECT button_key AS buttonKey, button_name AS buttonName, path,
              log_to_db AS logToDb, log_to_s3 AS logToS3
       FROM enr_log_button_config WHERE button_key = ?`,
    )
    .get(buttonKey);
  if (!r) return null;
  return {
    ...r,
    path: r.path || "",
    logToDb: Boolean(r.logToDb),
    logToS3: Boolean(r.logToS3),
  };
}

/**
 * Stub payload builder — concrete columns TBD.
 * Always includes buttonKey + a placeholder fields object.
 */
function buildStubPayload(buttonKey, context = {}) {
  return {
    buttonKey,
    // TODO: map real columns once logging field config is defined
    fields: {
      stub: true,
      recordedAt: new Date().toISOString(),
      ...context,
    },
  };
}

async function writeLogToDb({ buttonKey, buttonName, actor, payload }) {
  await ensureLoggingTables();
  await getDb()
    .prepare(
      `INSERT INTO enr_action_logs
         (button_key, button_name, actor_user_id, actor_email, payload_json, destination)
       VALUES (?, ?, ?, ?, ?, 'db')`,
    )
    .run(
      buttonKey,
      buttonName || null,
      actor?.id ?? null,
      actor?.email || null,
      JSON.stringify(payload || {}),
    );
  return { ok: true, destination: "db" };
}

/** Stub S3 writer — records a marker row until real S3 upload is wired. */
async function writeLogToS3({ buttonKey, buttonName, actor, payload }) {
  await ensureLoggingTables();
  // Placeholder: pretend we uploaded to s3://bac-enrichment-logs/… and keep a DB marker.
  const s3Stub = {
    bucket: "bac-enrichment-logs",
    key: `actions/${buttonKey}/${Date.now()}.json`,
    payload,
  };
  await getDb()
    .prepare(
      `INSERT INTO enr_action_logs
         (button_key, button_name, actor_user_id, actor_email, payload_json, destination)
       VALUES (?, ?, ?, ?, ?, 's3')`,
    )
    .run(
      buttonKey,
      buttonName || null,
      actor?.id ?? null,
      actor?.email || null,
      JSON.stringify(s3Stub),
    );
  return { ok: true, destination: "s3", s3: { bucket: s3Stub.bucket, key: s3Stub.key } };
}

/**
 * Central entry used by API when a button action fires.
 * Honors Settings → Logging checkboxes for that button_key.
 */
async function logButtonAction(buttonKey, context = {}, actor = null) {
  const config = await getButtonConfig(buttonKey);
  if (!config) {
    return { ok: false, skipped: true, reason: "unknown_button" };
  }
  if (!config.logToDb && !config.logToS3) {
    return { ok: true, skipped: true, reason: "logging_disabled" };
  }

  const payload = buildStubPayload(buttonKey, {
    path: config.path || undefined,
    ...context,
  });
  const results = [];
  if (config.logToDb) {
    results.push(
      await writeLogToDb({
        buttonKey,
        buttonName: config.buttonName,
        actor,
        payload,
      }),
    );
  }
  if (config.logToS3) {
    results.push(
      await writeLogToS3({
        buttonKey,
        buttonName: config.buttonName,
        actor,
        payload,
      }),
    );
  }
  return { ok: true, buttonKey, results };
}

module.exports = {
  DEFAULT_LOG_BUTTONS,
  ensureLoggingTables,
  listLogButtonConfig,
  updateLogButtonConfig,
  getButtonConfig,
  buildStubPayload,
  writeLogToDb,
  writeLogToS3,
  logButtonAction,
};
