/**
 * Enrichment-admin role management for Admin → Settings → User Roles.
 *
 * The role is the string flag users.is_enrichment_admin = 'yes' (NULL = not an admin). It is read on every
 * admin request by middleware/requireEnrichmentAdmin, so clearing it takes effect immediately, even for
 * someone who is already signed in.
 */
const { getDb } = require("../db/pg");

const IS_ADMIN_SQL = "lower(trim(coalesce(is_enrichment_admin, ''))) = 'yes'";
const MAX_PAGE_SIZE = 50;

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function signInMethods(row) {
  const methods = [];
  if (row.has_password) methods.push("Password");
  if (row.google_id) methods.push("Google");
  return methods.join(" + ") || "—";
}

/** Never includes the password hash or other credentials. */
function shapeUser(row) {
  return {
    id: row.id,
    name: row.name || "",
    email: row.email,
    signIn: signInMethods(row),
    isEnrichmentAdmin: String(row.is_enrichment_admin || "").trim().toLowerCase() === "yes",
    createdAt: row.created_at || null,
  };
}

const USER_COLUMNS = `id, name, email, google_id, (password_hash IS NOT NULL) AS has_password,
                      is_enrichment_admin, created_at`;

/**
 * One page of users. `admin: true` = current enrichment admins, `admin: false` = everyone else.
 * `q` matches name or email (case-insensitive substring).
 */
async function listUsers({ admin, q, page, pageSize } = {}) {
  const db = getDb();
  const size = Math.min(MAX_PAGE_SIZE, Math.max(1, Number.parseInt(pageSize, 10) || 10));
  const pageNum = Math.max(1, Number.parseInt(page, 10) || 1);

  const where = [admin ? IS_ADMIN_SQL : `NOT (${IS_ADMIN_SQL})`];
  const params = [];
  const term = String(q || "").trim();
  if (term) {
    // Escape LIKE wildcards so a search for "50%" or "a_b" is matched literally.
    const like = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
    where.push("(name ILIKE ? OR email ILIKE ?)");
    params.push(like, like);
  }
  const whereSql = where.join(" AND ");

  const total = Number(
    (await db.prepare(`SELECT COUNT(*) AS n FROM users WHERE ${whereSql}`).get(...params)).n,
  );
  const rows = await db
    .prepare(
      `SELECT ${USER_COLUMNS}
       FROM users
       WHERE ${whereSql}
       ORDER BY lower(coalesce(nullif(name, ''), email::text)), id
       LIMIT ? OFFSET ?`,
    )
    .all(...params, size, (pageNum - 1) * size);

  return { users: rows.map(shapeUser), total, page: pageNum, pageSize: size };
}

/**
 * Grant or remove the enrichment-admin role.
 * You cannot remove your own access, which also guarantees at least one admin always remains.
 */
async function setEnrichmentAdmin({ userId, admin, actingUserId }) {
  const db = getDb();
  const id = Number(userId);
  if (!Number.isInteger(id) || id <= 0) throw httpError(400, "Invalid user.");
  if (typeof admin !== "boolean") throw httpError(400, "Send { admin: true } or { admin: false }.");

  const existing = await db.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`).get(id);
  if (!existing) throw httpError(404, "User not found.");

  if (!admin && id === Number(actingUserId)) {
    throw httpError(400, "You can't remove your own admin access. Ask another admin to do it.");
  }

  await db
    .prepare(`UPDATE users SET is_enrichment_admin = ?, updated_at = now() WHERE id = ?`)
    .run(admin ? "yes" : null, id);

  console.log(
    `[user-roles] enrichment admin ${admin ? "GRANTED to" : "REMOVED from"} user ${id} by user ${actingUserId}`,
  );

  const updated = await db.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`).get(id);
  return shapeUser(updated);
}

module.exports = { listUsers, setEnrichmentAdmin };
