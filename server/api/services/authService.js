const crypto = require("crypto");
const { getDb } = require("../db/pg");

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const SESSION_DAYS = 30;
const RESET_HOURS = 2;
const VERIFY_CODE_MS = 3 * 60 * 1000;
const VERIFY_RESEND_MS = 15 * 1000;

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
  if (!user.email_verified) {
    const err = new Error(
      "Verify your email before signing in. Enter the code we sent, or click Send new code.",
    );
    err.status = 403;
    err.code = "email_unverified";
    throw err;
  }
  return user;
}

function randomVerificationCode() {
  return String(crypto.randomInt(0, 1e14)).padStart(14, "0");
}

function hashVerificationCode(code) {
  return crypto.createHash("sha256").update(String(code)).digest("hex");
}

/** Create a 14-digit code that expires in 3 minutes. Returns the plaintext code once. */
async function issueVerificationCode(email) {
  const user = await findUserByEmail(email);
  if (!user) {
    const err = new Error("No account found for that email.");
    err.status = 404;
    throw err;
  }
  if (user.email_verified) {
    const err = new Error("This email is already verified. You can sign in.");
    err.status = 400;
    throw err;
  }

  const latest = await getDb()
    .prepare(
      `SELECT created_at
       FROM email_verifications
       WHERE user_id = ? AND used_at IS NULL
       ORDER BY created_at DESC
       LIMIT 1`,
    )
    .get(user.id);
  if (latest && Date.now() - new Date(latest.created_at).getTime() < VERIFY_RESEND_MS) {
    const err = new Error("A code was just sent. Wait a few seconds, then request a new one.");
    err.status = 429;
    throw err;
  }

  const code = randomVerificationCode();
  await getDb()
    .prepare(
      `UPDATE email_verifications
       SET used_at = now()
       WHERE user_id = ? AND used_at IS NULL`,
    )
    .run(user.id);
  await getDb()
    .prepare(
      `INSERT INTO email_verifications (user_id, code_hash, expires_at)
       VALUES (?, ?, ?)`,
    )
    .run(user.id, hashVerificationCode(code), new Date(Date.now() + VERIFY_CODE_MS).toISOString());

  return { user, code };
}

async function verifyEmailCode(email, code) {
  const user = await findUserByEmail(email);
  const digits = String(code || "").replace(/\D/g, "");
  if (!user || digits.length !== 14) {
    const err = new Error("That code is incorrect or has expired.");
    err.status = 400;
    throw err;
  }
  if (user.email_verified) return user;

  const row = await getDb()
    .prepare(
      `SELECT id, code_hash
       FROM email_verifications
       WHERE user_id = ?
         AND used_at IS NULL
         AND expires_at > now()
       ORDER BY created_at DESC
       LIMIT 1`,
    )
    .get(user.id);

  const actual = Buffer.from(hashVerificationCode(digits), "hex");
  const expected = row ? Buffer.from(row.code_hash, "hex") : null;
  const matches =
    expected && expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  if (!matches) {
    const err = new Error("That code is incorrect or has expired.");
    err.status = 400;
    throw err;
  }

  await getDb().tx(async (t) => {
    await t
      .prepare(`UPDATE users SET email_verified = TRUE, updated_at = now() WHERE id = ?`)
      .run(user.id);
    await t.prepare(`UPDATE email_verifications SET used_at = now() WHERE id = ?`).run(row.id);
  });

  return await findUserById(user.id);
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
  if (!row || !row.email_verified) return null;
  return row;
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
         SET password_hash = ?, email_verified = TRUE, updated_at = now()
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
         SET email = ?, name = COALESCE(?, name), email_verified = TRUE, updated_at = now()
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
         SET google_id = ?, name = COALESCE(?, name), email_verified = TRUE, updated_at = now()
         WHERE id = ?`,
      )
      .run(String(googleId), String(name || "").trim() || null, byEmail.id);
    return await findUserById(byEmail.id);
  }

  const result = await getDb()
    .prepare(
      `INSERT INTO users (email, password_hash, name, google_id, email_verified)
       VALUES (?, NULL, ?, ?, TRUE)`,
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
  issueVerificationCode,
  verifyEmailCode,
  createSession,
  destroySession,
  getUserForSession,
  createPasswordReset,
  resetPasswordWithToken,
  upsertGoogleUser,
  createOAuthState,
  consumeOAuthState,
};
