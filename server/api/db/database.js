const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");

const DATA_DIR = path.join(__dirname, "../data");
const DB_PATH = process.env.AUTH_DB_PATH || path.join(DATA_DIR, "auth.sqlite");

let db;

function getDb() {
  if (db) return db;

  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");
  // Wait for writers (e.g. DB Browser) instead of failing immediately with "database is locked".
  db.pragma("busy_timeout = 5000");
  db.pragma("foreign_keys = ON");

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT,
      name TEXT,
      google_id TEXT UNIQUE,
      is_tournament_admin TEXT,
      is_enrichment_admin TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL,
      used_at TEXT
    );

    CREATE TABLE IF NOT EXISTS oauth_states (
      state TEXT PRIMARY KEY,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_password_resets_user_id ON password_resets(user_id);
  `);

  ensureUserAdminColumns(db);
  ensureBacFamilyTables(db);
  ensureOfferingCoverColumn(db);
  ensureOfferingRegistrationColumns(db);
  ensureOfferingPromoDurationColumns(db);
  ensureCoachProfileColumns(db);
  try {
    const { migratePageBodyHtml } = require("./migratePageBodyHtml");
    migratePageBodyHtml(db);
  } catch (err) {
    console.warn("migratePageBodyHtml failed:", err.message);
  }

  return db;
}

/** Cover image object key on enrichment offerings (added after the first schema). */
function ensureOfferingCoverColumn(db) {
  const cols = db.prepare("PRAGMA table_info(enr_offerings)").all();
  if (cols.length && !cols.some((c) => c.name === "cover_image_key")) {
    db.exec(`ALTER TABLE enr_offerings ADD COLUMN cover_image_key TEXT`);
  }
}

/** "Register directly with school" flag + note on enrichment offerings (afterschool). */
function ensureOfferingRegistrationColumns(db) {
  const cols = db.prepare("PRAGMA table_info(enr_offerings)").all();
  if (!cols.length) return;
  const have = new Set(cols.map((c) => c.name));
  if (!have.has("register_with_school")) {
    db.exec(
      `ALTER TABLE enr_offerings ADD COLUMN register_with_school INTEGER NOT NULL DEFAULT 0 CHECK (register_with_school IN (0, 1))`,
    );
  }
  if (!have.has("registration_details")) {
    db.exec(`ALTER TABLE enr_offerings ADD COLUMN registration_details TEXT`);
  }
  // Camps only: spring | summer | fall | winter (NULL = none), next to camp_type.
  if (!have.has("camp_season")) {
    db.exec(
      `ALTER TABLE enr_offerings ADD COLUMN camp_season TEXT CHECK (camp_season IN ('spring', 'summer', 'fall', 'winter') OR camp_season IS NULL)`,
    );
  }
}

/** duration_hours (Special events) and promote_on_home (all kinds) on enrichment offerings. */
function ensureOfferingPromoDurationColumns(db) {
  const cols = db.prepare("PRAGMA table_info(enr_offerings)").all();
  if (!cols.length) return;
  const have = new Set(cols.map((c) => c.name));
  if (!have.has("duration_hours")) {
    db.exec(
      `ALTER TABLE enr_offerings ADD COLUMN duration_hours REAL CHECK (duration_hours IS NULL OR (duration_hours > 0 AND duration_hours <= 99))`,
    );
  }
  if (!have.has("promote_on_home")) {
    db.exec(
      `ALTER TABLE enr_offerings ADD COLUMN promote_on_home INTEGER NOT NULL DEFAULT 0 CHECK (promote_on_home IN (0, 1))`,
    );
  }
}

/** Instructor profile fields on enr_coaches (added after the first schema). */
function ensureCoachProfileColumns(db) {
  const cols = db.prepare("PRAGMA table_info(enr_coaches)").all();
  if (!cols.length) return;
  const have = new Set(cols.map((c) => c.name));
  const add = [
    ["title", "TEXT"],
    ["phone", "TEXT"],
    ["uscf_rating", "INTEGER"],
    ["specialties", "TEXT"], // JSON array of strings
    ["can_teach", "TEXT"], // JSON array of offering kinds; NULL = derive from assignments
    ["photo_key", "TEXT"], // asset-store key, e.g. coach-photos/<uuid>.jpg
    ["show_public", "INTEGER NOT NULL DEFAULT 1"],
    ["background_verified", "INTEGER NOT NULL DEFAULT 0"],
  ];
  for (const [name, type] of add) {
    if (!have.has(name)) db.exec(`ALTER TABLE enr_coaches ADD COLUMN ${name} ${type}`);
  }

  // Public URL slug (firstname.lastname). SQLite can't add a UNIQUE column, so index it afterwards.
  if (!have.has("slug")) db.exec(`ALTER TABLE enr_coaches ADD COLUMN slug TEXT`);
  const { uniqueCoachSlug } = require("../services/coachSlug");
  const missing = db.prepare(`SELECT id, name FROM enr_coaches WHERE slug IS NULL OR slug = '' ORDER BY id`).all();
  if (missing.length) {
    const setSlug = db.prepare(`UPDATE enr_coaches SET slug = ? WHERE id = ?`);
    db.transaction(() => {
      for (const c of missing) setSlug.run(uniqueCoachSlug(db, c.name, c.id), c.id);
    })();
  }
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_enr_coaches_slug ON enr_coaches(slug)`);
}

/** Migrate existing DBs created before admin role columns existed. */
function ensureUserAdminColumns(db) {
  const cols = new Set(db.prepare("PRAGMA table_info(users)").all().map((c) => c.name));
  if (!cols.has("is_tournament_admin")) {
    db.exec(`ALTER TABLE users ADD COLUMN is_tournament_admin TEXT`);
  }
  if (!cols.has("is_enrichment_admin")) {
    db.exec(`ALTER TABLE users ADD COLUMN is_enrichment_admin TEXT`);
  }
}

/** Family / registration / payment tables for enrichment portal. */
function ensureBacFamilyTables(db) {
  // Drop retired columns from earlier stubs.
  const childCols = new Set(
    db.prepare(`PRAGMA table_info(bac_child_account)`).all().map((c) => c.name),
  );
  if (childCols.has("school_location_id")) {
    try {
      db.exec(`DROP INDEX IF EXISTS idx_bac_child_school_location`);
      db.exec(`ALTER TABLE bac_child_account DROP COLUMN school_location_id`);
    } catch (err) {
      console.warn("Could not drop bac_child_account.school_location_id:", err.message);
    }
  }
  const parentCols = new Set(
    db.prepare(`PRAGMA table_info(bac_parent_account)`).all().map((c) => c.name),
  );
  if (parentCols.has("user_id")) {
    try {
      db.exec(`DROP INDEX IF EXISTS idx_bac_parent_user`);
      db.exec(`ALTER TABLE bac_parent_account DROP COLUMN user_id`);
    } catch (err) {
      console.warn("Could not drop bac_parent_account.user_id:", err.message);
    }
  }
  const regCols = new Set(
    db.prepare(`PRAGMA table_info(bac_child_enr_registration)`).all().map((c) => c.name),
  );
  if (regCols.has("parent_account_id")) {
    try {
      db.exec(`DROP INDEX IF EXISTS idx_bac_reg_parent`);
      db.exec(`ALTER TABLE bac_child_enr_registration DROP COLUMN parent_account_id`);
    } catch (err) {
      console.warn("Could not drop bac_child_enr_registration.parent_account_id:", err.message);
    }
  }
  if (regCols.has("skill_level_id")) {
    try {
      db.exec(`ALTER TABLE bac_child_enr_registration DROP COLUMN skill_level_id`);
    } catch (err) {
      console.warn("Could not drop bac_child_enr_registration.skill_level_id:", err.message);
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS bac_child_account (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      first_name        TEXT    NOT NULL,
      last_name         TEXT    NOT NULL,
      preferred_name    TEXT,
      date_of_birth     TEXT,
      grade             TEXT,
      school_name       TEXT,
      gender            TEXT,
      uscf_id           TEXT,
      uscf_rating       INTEGER,
      chess_kid_username TEXT,
      chess_kid_rating  INTEGER,
      medical_notes     TEXT,
      notes             TEXT,
      is_active         INTEGER NOT NULL DEFAULT 1,
      created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at        TEXT    NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_bac_child_name
      ON bac_child_account(last_name COLLATE NOCASE, first_name COLLATE NOCASE);

    CREATE TABLE IF NOT EXISTS bac_parent_account (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      child_id          INTEGER NOT NULL REFERENCES bac_child_account(id) ON DELETE CASCADE,
      first_name        TEXT    NOT NULL,
      last_name         TEXT    NOT NULL,
      email             TEXT    NOT NULL COLLATE NOCASE,
      phone             TEXT,
      relationship      TEXT,
      address_line1     TEXT,
      address_line2     TEXT,
      city              TEXT,
      state             TEXT,
      postal_code       TEXT,
      country           TEXT    NOT NULL DEFAULT 'US',
      emergency_name    TEXT,
      emergency_phone   TEXT,
      is_primary        INTEGER NOT NULL DEFAULT 1,
      is_active         INTEGER NOT NULL DEFAULT 1,
      created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at        TEXT    NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_bac_parent_child ON bac_parent_account(child_id);
    CREATE INDEX IF NOT EXISTS idx_bac_parent_email ON bac_parent_account(email);

    CREATE TABLE IF NOT EXISTS bac_child_enr_registration (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      child_id          INTEGER NOT NULL REFERENCES bac_child_account(id) ON DELETE CASCADE,
      offering_id       INTEGER NOT NULL REFERENCES enr_offerings(id) ON DELETE RESTRICT,
      status            TEXT    NOT NULL DEFAULT 'pending'
                            CHECK (status IN (
                              'pending', 'confirmed', 'waitlisted',
                              'cancelled', 'completed', 'refunded'
                            )),
      registered_at     TEXT    NOT NULL DEFAULT (datetime('now')),
      confirmed_at      TEXT,
      cancelled_at      TEXT,
      amount_due_cents  INTEGER,
      amount_paid_cents INTEGER NOT NULL DEFAULT 0,
      notes             TEXT,
      source            TEXT,
      created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at        TEXT    NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_bac_reg_child ON bac_child_enr_registration(child_id);
    CREATE INDEX IF NOT EXISTS idx_bac_reg_offering ON bac_child_enr_registration(offering_id);
    CREATE INDEX IF NOT EXISTS idx_bac_reg_status ON bac_child_enr_registration(status);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_bac_reg_child_offering_active
      ON bac_child_enr_registration(child_id, offering_id)
      WHERE status IN ('pending', 'confirmed', 'waitlisted');

    CREATE TABLE IF NOT EXISTS bac_payment (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      registration_id   INTEGER REFERENCES bac_child_enr_registration(id) ON DELETE SET NULL,
      parent_account_id INTEGER REFERENCES bac_parent_account(id) ON DELETE SET NULL,
      child_id          INTEGER REFERENCES bac_child_account(id) ON DELETE SET NULL,
      amount_cents      INTEGER NOT NULL,
      currency          TEXT    NOT NULL DEFAULT 'USD',
      status            TEXT    NOT NULL DEFAULT 'pending'
                            CHECK (status IN (
                              'pending', 'paid', 'failed', 'refunded', 'partial'
                            )),
      method            TEXT
                            CHECK (method IS NULL OR method IN (
                              'card', 'paypal', 'check', 'cash', 'homeroom', 'comp', 'other'
                            )),
      provider          TEXT,
      provider_txn_id   TEXT,
      paid_at           TEXT,
      refunded_at       TEXT,
      refund_cents      INTEGER NOT NULL DEFAULT 0,
      notes             TEXT,
      created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at        TEXT    NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_bac_payment_registration ON bac_payment(registration_id);
    CREATE INDEX IF NOT EXISTS idx_bac_payment_parent ON bac_payment(parent_account_id);
    CREATE INDEX IF NOT EXISTS idx_bac_payment_child ON bac_payment(child_id);
    CREATE INDEX IF NOT EXISTS idx_bac_payment_status ON bac_payment(status);
    CREATE INDEX IF NOT EXISTS idx_bac_payment_provider_txn ON bac_payment(provider_txn_id);
  `);
}

module.exports = { getDb, DB_PATH };
