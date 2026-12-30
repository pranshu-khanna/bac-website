const { getDb } = require("../db/pg");
const { earlyBirdState } = require("./earlyBird");
const { listChildrenForUser, userOwnsChild, primaryParentIdForUserChild } = require("./familyService");

function bad(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function likePattern(raw) {
  return `%${String(raw).replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_")}%`;
}

async function getOfferingForRegistration(offeringId) {
  const id = Number(offeringId);
  if (!Number.isInteger(id) || id <= 0) throw bad("Invalid enrichment id.");
  const row = await getDb()
    .prepare(
      `SELECT id, title, status,
              fee_cents AS "feeCents",
              early_bird_mode AS "earlyBirdMode",
              early_bird_cents AS "earlyBirdCents",
              early_bird_until AS "earlyBirdUntil"
       FROM enr_offerings WHERE id = ?`,
    )
    .get(id);
  if (!row) throw bad("Offering not found.", 404);
  return row;
}

function assertPublished(offering) {
  if (offering.status !== "published") {
    throw bad("Registrations are available only for published programs.", 400);
  }
}

async function listOfferingRegistrations(offeringId) {
  const offering = await getOfferingForRegistration(offeringId);
  assertPublished(offering);

  const rows = await getDb()
    .prepare(
      `SELECT r.id,
              r.status,
              r.source,
              r.registered_at AS "registeredAt",
              r.confirmed_at AS "confirmedAt",
              r.amount_due_cents AS "amountDueCents",
              r.amount_paid_cents AS "amountPaidCents",
              c.id AS "childId",
              c.first_name AS "childFirstName",
              c.last_name AS "childLastName",
              c.grade,
              parent.first_name AS "parentFirstName",
              parent.last_name AS "parentLastName",
              parent.email AS "parentEmail",
              pay.status AS "paymentStatus",
              pay.method AS "paymentMethod",
              pay.provider AS "paymentProvider",
              pay.amount_cents AS "paymentAmountCents",
              pay.provider_order_id AS "paypalOrderId",
              pay.provider_txn_id AS "paypalTxnId",
              pay.paid_at AS "paidAt"
       FROM bac_child_enr_registration r
       JOIN bac_child_account c ON c.id = r.child_id
       LEFT JOIN (
         SELECT DISTINCT ON (child_id)
                child_id, first_name, last_name, email
         FROM bac_parent_account
         WHERE is_active = TRUE AND child_id IS NOT NULL
         ORDER BY child_id, is_primary DESC, id
       ) parent ON parent.child_id = r.child_id
       LEFT JOIN (
         SELECT DISTINCT ON (registration_id)
                registration_id, status, method, provider, amount_cents,
                provider_order_id, provider_txn_id, paid_at
         FROM bac_payment
         WHERE registration_id IS NOT NULL
         ORDER BY registration_id,
                  CASE status WHEN 'paid' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END,
                  id DESC
       ) pay ON pay.registration_id = r.id
       WHERE r.offering_id = ?
         AND r.status IN ('pending', 'confirmed', 'completed')
       ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END,
                lower(c.last_name), lower(c.first_name), r.id`,
    )
    .all(offering.id);

  const chargeCents =
    offering.feeCents == null ? 0 : Number(earlyBirdState(offering).chargeCents) || 0;

  return {
    offeringId: offering.id,
    title: offering.title,
    suggestedAmountCents: chargeCents,
    registrations: rows.map((row) => ({
      id: row.id,
      status: row.status,
      source: row.source || null,
      registeredAt: row.registeredAt,
      confirmedAt: row.confirmedAt,
      amountDueCents: row.amountDueCents != null ? Number(row.amountDueCents) : null,
      amountPaidCents: Number(row.amountPaidCents || 0),
      childId: row.childId,
      childName: [row.childFirstName, row.childLastName].filter(Boolean).join(" "),
      grade: row.grade || null,
      parentName: [row.parentFirstName, row.parentLastName].filter(Boolean).join(" "),
      parentEmail: row.parentEmail || null,
      paymentStatus: row.paymentStatus || null,
      paymentMethod: row.paymentMethod || null,
      paymentProvider: row.paymentProvider || null,
      paymentAmountCents: row.paymentAmountCents != null ? Number(row.paymentAmountCents) : null,
      paypalOrderId: row.paypalOrderId || null,
      paypalTxnId: row.paypalTxnId || null,
      paidAt: row.paidAt || null,
    })),
  };
}

async function searchRegistrationParents(query) {
  const q = String(query || "").trim();
  if (q.length < 2) return { parents: [] };
  const like = likePattern(q);

  const rows = await getDb()
    .prepare(
      `SELECT DISTINCT ON (COALESCE(p.user_id, -p.id))
              p.id,
              p.user_id AS "userId",
              p.first_name AS "firstName",
              p.last_name AS "lastName",
              p.email
       FROM bac_parent_account p
       WHERE p.is_active = TRUE
         AND (
           p.first_name ILIKE ? ESCAPE '\\'
           OR p.last_name ILIKE ? ESCAPE '\\'
           OR (p.first_name || ' ' || p.last_name) ILIKE ? ESCAPE '\\'
           OR p.email::text ILIKE ? ESCAPE '\\'
         )
         AND EXISTS (
           SELECT 1
           FROM bac_parent_account child_link
           JOIN bac_child_account c ON c.id = child_link.child_id AND c.is_active = TRUE
           WHERE child_link.is_active = TRUE
             AND child_link.child_id IS NOT NULL
             AND (
               (p.user_id IS NOT NULL AND child_link.user_id = p.user_id)
               OR (p.user_id IS NULL AND child_link.id = p.id)
             )
         )
       ORDER BY COALESCE(p.user_id, -p.id),
                CASE WHEN p.child_id IS NULL THEN 0 ELSE 1 END,
                p.is_primary DESC,
                p.id
       LIMIT 20`,
    )
    .all(like, like, like, like);

  return {
    parents: rows.map((row) => ({
      id: row.id,
      userId: row.userId || null,
      firstName: row.firstName,
      lastName: row.lastName,
      name: [row.firstName, row.lastName].filter(Boolean).join(" "),
      email: row.email,
    })),
  };
}

async function getActiveParent(parentAccountId) {
  const id = Number(parentAccountId);
  if (!Number.isInteger(id) || id <= 0) throw bad("Select a parent.");
  const parent = await getDb()
    .prepare(
      `SELECT id, user_id AS "userId", child_id AS "childId",
              first_name AS "firstName", last_name AS "lastName", email
       FROM bac_parent_account
       WHERE id = ? AND is_active = TRUE`,
    )
    .get(id);
  if (!parent) throw bad("Parent not found.", 404);
  return parent;
}

async function listChildrenForParentAccount(parentAccountId, offeringId) {
  const parent = await getActiveParent(parentAccountId);
  let children = [];
  if (parent.userId) {
    children = await listChildrenForUser(parent.userId);
  } else if (parent.childId) {
    const child = await getDb()
      .prepare(
        `SELECT id, first_name AS "firstName", last_name AS "lastName", grade
         FROM bac_child_account
         WHERE id = ? AND is_active = TRUE`,
      )
      .get(parent.childId);
    if (child) children = [child];
  }

  const oid = Number(offeringId);
  let enrolled = new Set();
  if (Number.isInteger(oid) && oid > 0 && children.length) {
    const ids = children.map((c) => c.id);
    const placeholders = ids.map(() => "?").join(", ");
    const regs = await getDb()
      .prepare(
        `SELECT child_id AS "childId"
         FROM bac_child_enr_registration
         WHERE offering_id = ?
           AND child_id IN (${placeholders})
           AND status IN ('pending', 'confirmed', 'waitlisted')`,
      )
      .all(oid, ...ids);
    enrolled = new Set(regs.map((r) => r.childId));
  }

  return {
    parent: {
      id: parent.id,
      userId: parent.userId || null,
      name: [parent.firstName, parent.lastName].filter(Boolean).join(" "),
      email: parent.email,
    },
    children: children.map((child) => ({
      id: child.id,
      firstName: child.firstName,
      lastName: child.lastName,
      name: [child.firstName, child.lastName].filter(Boolean).join(" "),
      grade: child.grade || null,
      alreadyRegistered: enrolled.has(child.id),
    })),
  };
}

async function parentOwnsChild(parent, childId) {
  if (parent.userId) return userOwnsChild(parent.userId, childId);
  return Number(parent.childId) === Number(childId);
}

function parseAmountCents(value) {
  if (value == null || value === "") throw bad("Enter the payment amount.");
  const cents = Number(value);
  if (!Number.isInteger(cents) || cents < 0) throw bad("Payment amount must be a dollar amount.");
  return cents;
}

function parsePaidOn(value) {
  const date = String(value || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw bad("Enter the date of the transaction.");
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  if (date > today) throw bad("Transaction date cannot be in the future.");
  return date;
}

function parsePaypalId(value, required) {
  const id = String(value || "").trim();
  if (!id) {
    if (required) throw bad("Enter the PayPal ID.");
    return null;
  }
  if (id.length > 64) throw bad("PayPal ID is too long.");
  return id;
}

async function addManualRegistration(offeringId, body = {}) {
  const { parentAccountId, childId } = body;
  const offering = await getOfferingForRegistration(offeringId);
  assertPublished(offering);

  const cid = Number(childId);
  if (!Number.isInteger(cid) || cid <= 0) throw bad("Select a child.");

  const parent = await getActiveParent(parentAccountId);
  if (!(await parentOwnsChild(parent, cid))) {
    throw bad("That child is not on this parent's profile.");
  }

  const child = await getDb()
    .prepare(
      `SELECT id, first_name AS "firstName", last_name AS "lastName"
       FROM bac_child_account
       WHERE id = ? AND is_active = TRUE`,
    )
    .get(cid);
  if (!child) throw bad("Child not found.", 404);

  const existing = await getDb()
    .prepare(
      `SELECT id, status
       FROM bac_child_enr_registration
       WHERE child_id = ? AND offering_id = ?
         AND status IN ('pending', 'confirmed', 'waitlisted')`,
    )
    .get(cid, offering.id);
  if (existing) {
    const label =
      existing.status === "confirmed"
        ? "already enrolled"
        : existing.status === "waitlisted"
          ? "waitlisted"
          : "already started a registration";
    throw bad(`This child is ${label} for this program.`, 409);
  }

  const amountCents = parseAmountCents(body.amountCents);
  const paypalTxnId = parsePaypalId(body.paypalTxnId, amountCents > 0);
  const paidOn = amountCents > 0 || body.paidOn ? parsePaidOn(body.paidOn) : null;
  if (paypalTxnId && !paidOn) throw bad("Enter the date of the transaction.");

  if (paypalTxnId) {
    const duplicate = await getDb()
      .prepare(
        `SELECT id FROM bac_payment
         WHERE provider_txn_id = ? AND status IN ('paid', 'pending')
         LIMIT 1`,
      )
      .get(paypalTxnId);
    if (duplicate) throw bad("That PayPal ID is already recorded on a payment.", 409);
  }

  const parentId = parent.userId
    ? await primaryParentIdForUserChild(parent.userId, cid)
    : parent.id;
  const paidAt = paidOn ? `${paidOn}T12:00:00-08:00` : null;

  const inserted = await getDb().tx(async (t) => {
    const reg = await t
      .prepare(
        `INSERT INTO bac_child_enr_registration
           (child_id, offering_id, status, amount_due_cents, amount_paid_cents,
            confirmed_at, source, notes)
         VALUES (?, ?, 'confirmed', ?, ?, NOW(), 'admin', ?)`,
      )
      .run(
        cid,
        offering.id,
        amountCents,
        amountCents,
        `Added by admin for ${[parent.firstName, parent.lastName].filter(Boolean).join(" ")}`,
      );

    if (amountCents > 0 || paypalTxnId) {
      await t
        .prepare(
          `INSERT INTO bac_payment
             (registration_id, parent_account_id, child_id, amount_cents, currency,
              status, method, provider, provider_txn_id, paid_at, notes)
           VALUES (?, ?, ?, ?, 'USD', 'paid', 'paypal', 'manual', ?, ?, ?)`,
        )
        .run(
          reg.lastInsertRowid,
          parentId,
          cid,
          amountCents,
          paypalTxnId,
          paidAt,
          "Recorded by admin",
        );
    }

    return reg;
  });

  return {
    ok: true,
    registrationId: inserted.lastInsertRowid,
    parentAccountId: parentId,
    childId: cid,
    childName: [child.firstName, child.lastName].filter(Boolean).join(" "),
    status: "confirmed",
    amountDueCents: amountCents,
    amountPaidCents: amountCents,
    paypalTxnId,
    paidOn,
  };
}

module.exports = {
  listOfferingRegistrations,
  searchRegistrationParents,
  listChildrenForParentAccount,
  addManualRegistration,
};
