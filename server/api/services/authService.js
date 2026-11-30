const crypto = require("crypto");
const { getDb } = require("../db/pg");

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const SESSION_DAYS = 30;
const RESET_HOURS = 2;

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    name: row.name || "",
    is_tournament_admin: row.is_tournament_admin || null,
    is_enrichment_admin: row.is_enrichment_admin || null,
  };
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, SCRYPT_PARAMS);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.startsWith("scrypt$")) return false;
  const [, saltHex, hashHex] = stored.split("$");
  if (!saltHex || !hashHex) return false;
  const salt = Buffer.from(saltHex, "hex");
  const expected = Buffer.from(hashHex, "hex");
  const actual = crypto.scryptSync(password, salt, expected.length, SCRYPT_PARAMS);
  return crypto.timingSafeEqual(expected, actual);
}

function createToken() {
  return crypto.randomBytes(32).toString("hex");
}

function expiresInDays(days) {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

function expiresInHours(hours) {
  return new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
}

async function findUserByEmail(email) {
  return await getDb()
    .prepare("SELECT * FROM users WHERE email = ?")
    .get(normalizeEmail(email));
}

async function findUserById(id) {
  return await getDb().prepare("SELECT * FROM users WHERE id = ?").get(id);
}

async function createUser({ email, password, name }) {
  const normalized = normalizeEmail(email);
  if (!normalized || !normalized.includes("@")) {
    const err = new Error("Enter a valid email address.");
    err.status = 400;
    throw err;
  }
  if (!password || String(password).length < 8) {
    const err = new Error("Password must be at least 8 characters.");
    err.status = 400;
    throw err;
  }

  const existing = await findUserByEmail(normalized);
  if (existing) {
    const err = new Error("An account with this email already exists.");
    err.status = 409;
    throw err;
  }

  const result = await getDb()
    .prepare(
      `INSERT INTO users (email, password_hash, name)
       VALUES (?, ?, ?)`,
    )
    .run(normalized, hashPassword(password), String(name || "").trim() || null);

  return await findUserById(result.lastInsertRowid);
}

async function authenticateUser(email, password) {
  const user = await findUserByEmail(email);
  if (!user || !user.password_hash || !verifyPassword(password, user.password_hash)) {
    const err = new Error("Invalid email or password.");
    err.status = 401;
    throw err;
  }
  return user;
}

async function createSession(userId) {
  const token = createToken();
  await getDb()
    .prepare(
      `INSERT INTO sessions (token, user_id, expires_at)
       VALUES (?, ?, ?)`,
    )
    .run(token, userId, expiresInDays(SESSION_DAYS));
  return token;
}

async function destroySession(token) {
  if (!token) return;
  await getDb().prepare("DELETE FROM sessions WHERE token = ?").run(token);
}

async function getUserForSession(token) {
  if (!token) return null;
  const row = await getDb()
    .prepare(
      `SELECT users.*
       FROM sessions
       JOIN users ON users.id = sessions.user_id
       WHERE sessions.token = ?
         AND sessions.expires_at > now()`,
    )
    .get(token);
  return row || null;
}

async function createPasswordReset(email) {
  const user = await findUserByEmail(email);
  if (!user) return null;

  const token = createToken();
  await getDb()
    .prepare(
      `INSERT INTO password_resets (token, user_id, expires_at)
       VALUES (?, ?, ?)`,
    )
    .run(token, user.id, expiresInHours(RESET_HOURS));

  return { user, token };
}

async function resetPasswordWithToken(token, password) {
  if (!password || String(password).length < 8) {
    const err = new Error("Password must be at least 8 characters.");
    err.status = 400;
    throw err;
  }

  const row = await getDb()
    .prepare(
      `SELECT *
       FROM password_resets
       WHERE token = ?
         AND used_at IS NULL
         AND expires_at > now()`,
    )
    .get(token);

  if (!row) {
    const err = new Error("This reset link is invalid or has expired.");
    err.status = 400;
    throw err;
  }

  await getDb().tx(async (t) => {
    await t
      .prepare(
        `UPDATE users
         SET password_hash = ?, updated_at = now()
         WHERE id = ?`,
      )
      .run(hashPassword(password), row.user_id);
    await t
      .prepare(`UPDATE password_resets SET used_at = now() WHERE token = ?`)
      .run(token);
    await t.prepare("DELETE FROM sessions WHERE user_id = ?").run(row.user_id);
  });

  return await findUserById(row.user_id);
}

async function findUserByGoogleId(googleId) {
  if (!googleId) return null;
  return await getDb().prepare("SELECT * FROM users WHERE google_id = ?").get(String(googleId));
}

async function upsertGoogleUser({ googleId, email, name }) {
  const normalized = normalizeEmail(email);
  if (!googleId || !normalized || !normalized.includes("@")) {
    const err = new Error("Google account is missing required profile details.");
    err.status = 400;
    throw err;
  }

  const byGoogle = await findUserByGoogleId(googleId);
  if (byGoogle) {
    await getDb()
      .prepare(
        `UPDATE users
         SET email = ?, name = COALESCE(?, name), updated_at = now()
         WHERE id = ?`,
      )
      .run(normalized, String(name || "").trim() || null, byGoogle.id);
    return await findUserById(byGoogle.id);
  }

  const byEmail = await findUserByEmail(normalized);
  if (byEmail) {
    await getDb()
      .prepare(
        `UPDATE users
         SET google_id = ?, name = COALESCE(?, name), updated_at = now()
         WHERE id = ?`,
      )
      .run(String(googleId), String(name || "").trim() || null, byEmail.id);
    return await findUserById(byEmail.id);
  }

  const result = await getDb()
    .prepare(
      `INSERT INTO users (email, password_hash, name, google_id)
       VALUES (?, NULL, ?, ?)`,
    )
    .run(normalized, String(name || "").trim() || null, String(googleId));

  return await findUserById(result.lastInsertRowid);
}

async function createOAuthState() {
  const state = createToken();
  await getDb()
    .prepare(
      `INSERT INTO oauth_states (state, expires_at)
       VALUES (?, ?)`,
    )
    .run(state, expiresInHours(1));
  return state;
}

async function consumeOAuthState(state) {
  if (!state) return false;
  const row = await getDb()
    .prepare(
      `SELECT state
       FROM oauth_states
       WHERE state = ?
         AND expires_at > now()`,
    )
    .get(state);
  if (!row) return false;
  await getDb().prepare("DELETE FROM oauth_states WHERE state = ?").run(state);
  return true;
}

module.exports = {
  normalizeEmail,
  publicUser,
  createUser,
  authenticateUser,
  createSession,
  destroySession,
  getUserForSession,
  createPasswordReset,
  resetPasswordWithToken,
  upsertGoogleUser,
  createOAuthState,
  consumeOAuthState,
};
