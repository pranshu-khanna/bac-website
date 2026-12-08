const { getDb } = require("../db/pg");

function splitName(fullName) {
  const parts = String(fullName || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return { first: "Parent", last: "" };
  if (parts.length === 1) return { first: parts[0], last: "" };
  return { first: parts[0], last: parts.slice(1).join(" ") };
}

function mapChildRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    firstName: row.firstName || "",
    lastName: row.lastName || "",
    preferredName: row.preferredName || "",
    dateOfBirth: row.dateOfBirth ? String(row.dateOfBirth).slice(0, 10) : "",
    grade: row.grade || "",
    schoolName: row.schoolName || "",
    gender: row.gender || "",
    uscfId: row.uscfId || "",
    uscfRating: row.uscfRating != null ? Number(row.uscfRating) : null,
    chessKidUsername: row.chessKidUsername || "",
    chessKidRating: row.chessKidRating != null ? Number(row.chessKidRating) : null,
    medicalNotes: row.medicalNotes || "",
    notes: row.notes || "",
  };
}

const CHILD_SELECT = `
  c.id,
  c.first_name AS "firstName",
  c.last_name AS "lastName",
  c.preferred_name AS "preferredName",
  c.date_of_birth AS "dateOfBirth",
  c.grade,
  c.school_name AS "schoolName",
  c.gender,
  c.uscf_id AS "uscfId",
  c.uscf_rating AS "uscfRating",
  c.chess_kid_username AS "chessKidUsername",
  c.chess_kid_rating AS "chessKidRating",
  c.medical_notes AS "medicalNotes",
  c.notes
`;

async function listChildrenForUser(userId) {
  const rows = await getDb()
    .prepare(
      `SELECT ${CHILD_SELECT}
       FROM bac_child_account c
       JOIN bac_parent_account p ON p.child_id = c.id
       WHERE p.user_id = ?
         AND p.is_active = TRUE
         AND c.is_active = TRUE
       ORDER BY lower(c.first_name), lower(c.last_name), c.id`,
    )
    .all(userId);
  return rows.map(mapChildRow);
}

async function userOwnsChild(userId, childId) {
  const row = await getDb()
    .prepare(
      `SELECT p.id
       FROM bac_parent_account p
       WHERE p.user_id = ? AND p.child_id = ? AND p.is_active = TRUE`,
    )
    .get(userId, childId);
  return Boolean(row);
}

/**
 * Create a child and a primary parent row linked to the logged-in user.
 * Parent name/email default from the user account.
 */
async function latestParentContactForUser(userId) {
  return getDb()
    .prepare(
      `SELECT first_name AS "firstName", last_name AS "lastName", email, phone, relationship,
              address_line1 AS "addressLine1", address_line2 AS "addressLine2",
              city, state, postal_code AS "postalCode", country,
              emergency_name AS "emergencyName", emergency_phone AS "emergencyPhone"
       FROM bac_parent_account
       WHERE user_id = ? AND is_active = TRUE
       ORDER BY (child_id IS NULL) DESC, is_primary DESC, updated_at DESC NULLS LAST, id DESC
       LIMIT 1`,
    )
    .get(userId);
}

function normalizeChildFields(body = {}) {
  const first = String(body.firstName || "").trim();
  const last = String(body.lastName || "").trim();
  if (!first || !last) {
    const err = new Error("Child first and last name are required.");
    err.status = 400;
    throw err;
  }
  const dob = String(body.dateOfBirth || "").trim() || null;
  if (dob && !/^\d{4}-\d{2}-\d{2}$/.test(dob)) {
    const err = new Error("Date of birth must be YYYY-MM-DD.");
    err.status = 400;
    throw err;
  }
  return {
    firstName: first,
    lastName: last,
    preferredName: String(body.preferredName || "").trim() || null,
    dateOfBirth: dob,
    grade: String(body.grade || "").trim() || null,
    schoolName: String(body.schoolName || "").trim() || null,
    gender: String(body.gender || "").trim() || null,
    uscfId: String(body.uscfId || "").trim() || null,
    chessKidUsername: String(body.chessKidUsername || "").trim() || null,
    medicalNotes: String(body.medicalNotes || "").trim() || null,
    notes: String(body.notes || "").trim() || null,
  };
}

async function createChildForUser(user, body = {}) {
  const fields = normalizeChildFields(body);

  const email = String(user.email || "").trim();
  if (!email) {
    const err = new Error("Your account needs an email address to register a child.");
    err.status = 400;
    throw err;
  }

  const existing = await latestParentContactForUser(user.id);
  const fallbackName = splitName(user.name);
  const parentFirst = (existing?.firstName || fallbackName.first || "Parent").trim();
  const parentLast = (existing?.lastName || fallbackName.last || parentFirst).trim();

  return getDb().tx(async (t) => {
    const childIns = await t
      .prepare(
        `INSERT INTO bac_child_account
           (first_name, last_name, preferred_name, date_of_birth, grade, school_name,
            gender, uscf_id, chess_kid_username, medical_notes, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        fields.firstName,
        fields.lastName,
        fields.preferredName,
        fields.dateOfBirth,
        fields.grade,
        fields.schoolName,
        fields.gender,
        fields.uscfId,
        fields.chessKidUsername,
        fields.medicalNotes,
        fields.notes,
      );
    const childId = childIns.lastInsertRowid;

    const stub = await t
      .prepare(
        `SELECT id FROM bac_parent_account
         WHERE user_id = ? AND child_id IS NULL AND is_active = TRUE
         ORDER BY id LIMIT 1`,
      )
      .get(user.id);

    if (stub?.id) {
      await t
        .prepare(
          `UPDATE bac_parent_account
           SET child_id = ?, first_name = ?, last_name = ?, email = ?,
               phone = COALESCE(phone, ?),
               relationship = COALESCE(relationship, ?),
               address_line1 = COALESCE(address_line1, ?),
               address_line2 = COALESCE(address_line2, ?),
               city = COALESCE(city, ?),
               state = COALESCE(state, ?),
               postal_code = COALESCE(postal_code, ?),
               country = COALESCE(country, ?),
               emergency_name = COALESCE(emergency_name, ?),
               emergency_phone = COALESCE(emergency_phone, ?),
               is_primary = TRUE,
               updated_at = NOW()
           WHERE id = ?`,
        )
        .run(
          childId,
          parentFirst,
          parentLast,
          email,
          existing?.phone || null,
          existing?.relationship || "guardian",
          existing?.addressLine1 || null,
          existing?.addressLine2 || null,
          existing?.city || null,
          existing?.state || null,
          existing?.postalCode || null,
          existing?.country || "US",
          existing?.emergencyName || null,
          existing?.emergencyPhone || null,
          stub.id,
        );
    } else {
      await t
        .prepare(
          `INSERT INTO bac_parent_account
             (child_id, user_id, first_name, last_name, email, phone, relationship,
              address_line1, address_line2, city, state, postal_code, country,
              emergency_name, emergency_phone, is_primary)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, TRUE)`,
        )
        .run(
          childId,
          user.id,
          parentFirst,
          parentLast,
          email,
          existing?.phone || null,
          existing?.relationship || "guardian",
          existing?.addressLine1 || null,
          existing?.addressLine2 || null,
          existing?.city || null,
          existing?.state || null,
          existing?.postalCode || null,
          existing?.country || "US",
          existing?.emergencyName || null,
          existing?.emergencyPhone || null,
        );
    }

    return mapChildRow({
      id: childId,
      firstName: fields.firstName,
      lastName: fields.lastName,
      preferredName: fields.preferredName,
      dateOfBirth: fields.dateOfBirth,
      grade: fields.grade,
      schoolName: fields.schoolName,
      gender: fields.gender,
      uscfId: fields.uscfId,
      uscfRating: null,
      chessKidUsername: fields.chessKidUsername,
      chessKidRating: null,
      medicalNotes: fields.medicalNotes,
      notes: fields.notes,
    });
  });
}

async function primaryParentIdForUserChild(userId, childId) {
  const row = await getDb()
    .prepare(
      `SELECT id FROM bac_parent_account
       WHERE user_id = ? AND child_id = ? AND is_active = TRUE
       ORDER BY is_primary DESC, id
       LIMIT 1`,
    )
    .get(userId, childId);
  return row?.id || null;
}

function emptyProfile(user) {
  const parts = splitName(user.name);
  return {
    userId: user.id,
    firstName: user.name ? parts.first : "",
    lastName: parts.last,
    phone: "",
    relationship: "guardian",
    addressLine1: "",
    addressLine2: "",
    city: "",
    state: "",
    postalCode: "",
    country: "US",
    emergencyName: "",
    emergencyPhone: "",
    email: user.email,
    name: user.name || "",
  };
}

function mapParentRowToProfile(user, row) {
  if (!row) return emptyProfile(user);
  return {
    ...emptyProfile(user),
    firstName: row.firstName || "",
    lastName: row.lastName || "",
    phone: row.phone || "",
    relationship: row.relationship || "guardian",
    addressLine1: row.addressLine1 || "",
    addressLine2: row.addressLine2 || "",
    city: row.city || "",
    state: row.state || "",
    postalCode: row.postalCode || "",
    country: row.country || "US",
    emergencyName: row.emergencyName || "",
    emergencyPhone: row.emergencyPhone || "",
    email: user.email,
    name: user.name || "",
  };
}

async function getProfileForUser(user) {
  const row = await latestParentContactForUser(user.id);
  return mapParentRowToProfile(user, row);
}

async function updateProfileForUser(user, body = {}) {
  const firstName = String(body.firstName ?? "").trim();
  const lastName = String(body.lastName ?? "").trim();
  const phone = String(body.phone ?? "").trim() || null;
  const relationship = String(body.relationship ?? "guardian").trim() || "guardian";
  const addressLine1 = String(body.addressLine1 ?? "").trim() || null;
  const addressLine2 = String(body.addressLine2 ?? "").trim() || null;
  const city = String(body.city ?? "").trim() || null;
  const state = String(body.state ?? "").trim() || null;
  const postalCode = String(body.postalCode ?? "").trim() || null;
  const country = String(body.country ?? "US").trim() || "US";
  const emergencyName = String(body.emergencyName ?? "").trim() || null;
  const emergencyPhone = String(body.emergencyPhone ?? "").trim() || null;
  const email = String(user.email || "").trim();

  if (!firstName || !lastName) {
    const err = new Error("First and last name are required.");
    err.status = 400;
    throw err;
  }
  if (!email) {
    const err = new Error("Your account needs an email address.");
    err.status = 400;
    throw err;
  }

  const displayName = `${firstName} ${lastName}`.replace(/\s+/g, " ").trim();

  await getDb().tx(async (t) => {
    await t.prepare(`UPDATE users SET name = ?, updated_at = NOW() WHERE id = ?`).run(displayName, user.id);

    const existing = await t
      .prepare(
        `SELECT COUNT(*)::int AS n FROM bac_parent_account WHERE user_id = ? AND is_active = TRUE`,
      )
      .get(user.id);

    if (Number(existing?.n) > 0) {
      await t
        .prepare(
          `UPDATE bac_parent_account
           SET first_name = ?, last_name = ?, email = ?, phone = ?, relationship = ?,
               address_line1 = ?, address_line2 = ?, city = ?, state = ?, postal_code = ?,
               country = ?, emergency_name = ?, emergency_phone = ?, updated_at = NOW()
           WHERE user_id = ? AND is_active = TRUE`,
        )
        .run(
          firstName,
          lastName,
          email,
          phone,
          relationship,
          addressLine1,
          addressLine2,
          city,
          state,
          postalCode,
          country,
          emergencyName,
          emergencyPhone,
          user.id,
        );
    } else {
      // No children yet — keep a single parent row with null child_id as the account profile.
      await t
        .prepare(
          `INSERT INTO bac_parent_account
             (child_id, user_id, first_name, last_name, email, phone, relationship,
              address_line1, address_line2, city, state, postal_code, country,
              emergency_name, emergency_phone, is_primary)
           VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, TRUE)`,
        )
        .run(
          user.id,
          firstName,
          lastName,
          email,
          phone,
          relationship,
          addressLine1,
          addressLine2,
          city,
          state,
          postalCode,
          country,
          emergencyName,
          emergencyPhone,
        );
    }
  });

  return getProfileForUser({ ...user, name: displayName });
}

async function updateChildForUser(userId, childId, body = {}) {
  if (!(await userOwnsChild(userId, childId))) {
    const err = new Error("That child is not on your account.");
    err.status = 403;
    throw err;
  }
  const fields = normalizeChildFields(body);

  await getDb()
    .prepare(
      `UPDATE bac_child_account
       SET first_name = ?, last_name = ?, preferred_name = ?, date_of_birth = ?,
           grade = ?, school_name = ?, gender = ?, uscf_id = ?,
           chess_kid_username = ?, medical_notes = ?, notes = ?, updated_at = NOW()
       WHERE id = ?`,
    )
    .run(
      fields.firstName,
      fields.lastName,
      fields.preferredName,
      fields.dateOfBirth,
      fields.grade,
      fields.schoolName,
      fields.gender,
      fields.uscfId,
      fields.chessKidUsername,
      fields.medicalNotes,
      fields.notes,
      childId,
    );

  const row = await getDb()
    .prepare(`SELECT ${CHILD_SELECT} FROM bac_child_account c WHERE c.id = ?`)
    .get(childId);
  return mapChildRow(row);
}

async function listPaymentsForUser(userId) {
  return getDb()
    .prepare(
      `SELECT DISTINCT ON (p.id)
              p.id,
              p.amount_cents AS "amountCents",
              p.currency,
              p.status,
              p.method,
              p.paid_at AS "paidAt",
              p.created_at AS "createdAt",
              o.title AS "programTitle",
              o.slug AS "programSlug",
              c.first_name AS "childFirstName",
              c.last_name AS "childLastName"
       FROM bac_payment p
       JOIN bac_parent_account pa ON pa.child_id = p.child_id AND pa.user_id = ?
       LEFT JOIN bac_child_enr_registration r ON r.id = p.registration_id
       LEFT JOIN enr_offerings o ON o.id = r.offering_id
       LEFT JOIN bac_child_account c ON c.id = p.child_id
       ORDER BY p.id DESC, COALESCE(p.paid_at, p.created_at) DESC`,
    )
    .all(userId);
}

module.exports = {
  listChildrenForUser,
  createChildForUser,
  updateChildForUser,
  userOwnsChild,
  primaryParentIdForUserChild,
  getProfileForUser,
  updateProfileForUser,
  listPaymentsForUser,
};
