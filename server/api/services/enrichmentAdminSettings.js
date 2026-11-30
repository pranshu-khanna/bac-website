/**
 * Key/value admin settings for enrichment (asset store path, etc.), stored in
 * enr_admin_setting.
 *
 * Reads are synchronous and served from an in-memory cache because the asset
 * store root is needed while building responses (cover/school image URLs).
 * The cache is loaded at startup (loadAdminSettings), updated on every write,
 * and refreshed periodically so other API instances pick up changes.
 */
const path = require("path");
const { getDb } = require("../db/pg");

const SETTING_ASSET_STORE_BUCKET_ROOT = "asset_store_bucket_root";
const REFRESH_MS = 60 * 1000;

// Used only when the enr_admin_setting row is missing/blank (e.g. a brand-new database); an existing
// row always wins. Set ASSET_STORE_ROOT=s3://bucket[/prefix] to start on S3 like production does;
// otherwise fall back to the local (git-ignored) s3_bucket folder for fully offline dev.
const DEFAULT_ASSET_STORE_BUCKET_ROOT =
  String(process.env.ASSET_STORE_ROOT || "").trim() ||
  path.resolve(__dirname, "../../../s3_bucket");

let cache = new Map();
let refreshTimer = null;

/** (Re)load every setting from the database into the cache. */
async function loadAdminSettings() {
  const rows = await getDb().prepare(`SELECT setting_name, setting_value FROM enr_admin_setting`).all();
  cache = new Map(rows.map((r) => [r.setting_name, String(r.setting_value)]));
  return cache;
}

/** Seed the default row if missing, load the cache, and keep it fresh. Call once at startup. */
async function ensureAdminSettingsTable() {
  const db = getDb();
  await db
    .prepare(
      `INSERT INTO enr_admin_setting (setting_name, setting_value) VALUES (?, ?)
       ON CONFLICT (setting_name) DO NOTHING`,
    )
    .run(SETTING_ASSET_STORE_BUCKET_ROOT, DEFAULT_ASSET_STORE_BUCKET_ROOT);
  await loadAdminSettings();
  if (!refreshTimer) {
    refreshTimer = setInterval(() => {
      loadAdminSettings().catch((err) => console.warn("admin settings refresh failed:", err.message));
    }, REFRESH_MS);
    refreshTimer.unref();
  }
}

function getAdminSetting(settingName) {
  const value = cache.get(String(settingName || ""));
  return value === undefined ? null : value;
}

async function setAdminSetting(settingName, settingValue) {
  const name = String(settingName || "").trim();
  if (!name) {
    const err = new Error("setting_name is required");
    err.status = 400;
    throw err;
  }
  const value = settingValue == null ? "" : String(settingValue);
  await getDb()
    .prepare(
      `INSERT INTO enr_admin_setting (setting_name, setting_value)
       VALUES (?, ?)
       ON CONFLICT (setting_name) DO UPDATE SET setting_value = excluded.setting_value`,
    )
    .run(name, value);
  cache.set(name, value);
  return value;
}

function getAssetStoreBucketRoot() {
  const value = getAdminSetting(SETTING_ASSET_STORE_BUCKET_ROOT);
  const trimmed = String(value || "").trim();
  return trimmed || DEFAULT_ASSET_STORE_BUCKET_ROOT;
}

async function setAssetStoreBucketRoot(bucketRoot) {
  const value = String(bucketRoot || "").trim();
  if (!value) {
    const err = new Error("Asset store path / URL is required");
    err.status = 400;
    throw err;
  }
  await setAdminSetting(SETTING_ASSET_STORE_BUCKET_ROOT, value);
  return { bucketRoot: getAssetStoreBucketRoot() };
}

function getAssetStoreSettings() {
  return { bucketRoot: getAssetStoreBucketRoot() };
}

module.exports = {
  SETTING_ASSET_STORE_BUCKET_ROOT,
  DEFAULT_ASSET_STORE_BUCKET_ROOT,
  ensureAdminSettingsTable,
  loadAdminSettings,
  getAdminSetting,
  setAdminSetting,
  getAssetStoreBucketRoot,
  setAssetStoreBucketRoot,
  getAssetStoreSettings,
};
