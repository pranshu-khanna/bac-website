const { getDb } = require("../db/pg");
const {
  userOwnsChild,
  primaryParentIdForUserChild,
} = require("./familyService");
const paypal = require("./paypal");
const { earlyBirdState } = require("./earlyBird");

async function getPublishedOffering(offeringId) {
  return getDb()
    .prepare(
      `SELECT id, title, fee_cents AS "feeCents", fee_text AS "feeText",
              early_bird_mode AS "earlyBirdMode", early_bird_cents AS "earlyBirdCents",
              early_bird_until AS "earlyBirdUntil",
              register_with_school AS "registerWithSchool", status
       FROM enr_offerings WHERE id = ?`,
    )
    .get(offeringId);
}

/**
 * Start enrollment for a child in an offering.
 * - fee_cents null → 400 (admin must set numeric fee)
 * - fee_cents 0 → confirmed registration, no payment
 * - fee_cents > 0 → pending registration + pending paypal payment
 */
async function createRegistration(user, { offeringId, childId }) {
  const oid = Number(offeringId);
  const cid = Number(childId);
  if (!Number.isInteger(oid) || oid <= 0 || !Number.isInteger(cid) || cid <= 0) {
    const err = new Error("offeringId and childId are required.");
    err.status = 400;
    throw err;
  }

  if (!(await userOwnsChild(user.id, cid))) {
    const err = new Error("That child is not on your account.");
    err.status = 403;
    throw err;
  }

  const offering = await getPublishedOffering(oid);
  if (!offering || offering.status !== "published") {
    const err = new Error("That program is not available for registration.");
    err.status = 404;
    throw err;
  }
  if (Number(offering.registerWithSchool) === 1) {
    const err = new Error("This program registers through the school, not online payment.");
    err.status = 400;
    throw err;
  }
  if (offering.feeCents == null) {
    const err = new Error(
      "Online payment is not set up for this program yet (missing numeric fee). Please contact Bay Area Chess.",
    );
    err.status = 400;
    throw err;
  }

  const regularCents = Number(offering.feeCents);
  if (!Number.isFinite(regularCents) || regularCents < 0) {
    const err = new Error("Invalid program fee.");
    err.status = 400;
    throw err;
  }
  const feeCents = earlyBirdState(offering).chargeCents;
  if (!Number.isFinite(feeCents) || feeCents < 0) {
    const err = new Error("Invalid program fee.");
    err.status = 400;
    throw err;
  }

  const parentId = await primaryParentIdForUserChild(user.id, cid);

  const existing = await getDb()
    .prepare(
      `SELECT id, status, amount_due_cents AS "amountDueCents"
       FROM bac_child_enr_registration
       WHERE child_id = ? AND offering_id = ?
         AND status IN ('pending', 'confirmed', 'waitlisted')`,
    )
    .get(cid, oid);
  if (existing) {
    if (existing.status === "confirmed" || existing.status === "waitlisted") {
      const err = new Error(
        existing.status === "confirmed"
          ? "This child is already enrolled in this program."
          : "This child is waitlisted for this program.",
      );
      err.status = 409;
      throw err;
    }
    // Resume an unfinished paid checkout (pending registration + pending PayPal payment).
    // Always use the offering's current fee — admin may have changed price since checkout started.
    if (feeCents > 0) {
      const pendingPay = await getDb()
        .prepare(
          `SELECT id, amount_cents AS "amountCents", status, provider_order_id AS "providerOrderId"
           FROM bac_payment
           WHERE registration_id = ? AND status = 'pending'
           ORDER BY id DESC LIMIT 1`,
        )
        .get(existing.id);
      if (pendingPay) {
        if (Number(pendingPay.amountCents) !== feeCents) {
          await getDb()
            .prepare(
              `UPDATE bac_child_enr_registration
               SET amount_due_cents = ?, updated_at = NOW()
               WHERE id = ?`,
            )
            .run(feeCents, existing.id);
          await getDb()
            .prepare(
              `UPDATE bac_payment
               SET amount_cents = ?,
                   provider_order_id = NULL,
                   updated_at = NOW()
               WHERE id = ?`,
            )
            .run(feeCents, pendingPay.id);
        }
        return {
          registrationId: existing.id,
          paymentId: pendingPay.id,
          status: "pending",
          amountCents: feeCents,
          needsPayment: true,
          offeringTitle: offering.title,
          resumed: true,
        };
      }
    }
    const err = new Error("A registration for this child is already in progress.");
    err.status = 409;
    throw err;
  }

  if (feeCents === 0) {
    const reg = await getDb()
      .prepare(
        `INSERT INTO bac_child_enr_registration
           (child_id, offering_id, status, amount_due_cents, amount_paid_cents, confirmed_at, source)
         VALUES (?, ?, 'confirmed', 0, 0, NOW(), 'website')`,
      )
      .run(cid, oid);
    return {
      registrationId: reg.lastInsertRowid,
      paymentId: null,
      status: "confirmed",
      amountCents: 0,
      needsPayment: false,
      offeringTitle: offering.title,
    };
  }

  return getDb().tx(async (t) => {
    const reg = await t
      .prepare(
        `INSERT INTO bac_child_enr_registration
           (child_id, offering_id, status, amount_due_cents, amount_paid_cents, source)
         VALUES (?, ?, 'pending', ?, 0, 'website')`,
      )
      .run(cid, oid, feeCents);
    const registrationId = reg.lastInsertRowid;

    const pay = await t
      .prepare(
        `INSERT INTO bac_payment
           (registration_id, parent_account_id, child_id, amount_cents, currency,
            status, method, provider)
         VALUES (?, ?, ?, ?, 'USD', 'pending', 'paypal', 'paypal')`,
      )
      .run(registrationId, parentId, cid, feeCents);

    return {
      registrationId,
      paymentId: pay.lastInsertRowid,
      status: "pending",
      amountCents: feeCents,
      needsPayment: true,
      offeringTitle: offering.title,
    };
  });
}

async function paymentOwnedByUser(paymentId, userId) {
  return getDb()
    .prepare(
      `SELECT pay.id, pay.registration_id AS "registrationId", pay.amount_cents AS "amountCents",
              pay.currency, pay.status, pay.provider_order_id AS "providerOrderId",
              pay.child_id AS "childId", pay.parent_account_id AS "parentAccountId",
              r.offering_id AS "offeringId", o.title AS "offeringTitle"
       FROM bac_payment pay
       JOIN bac_child_enr_registration r ON r.id = pay.registration_id
       JOIN enr_offerings o ON o.id = r.offering_id
       JOIN bac_parent_account p ON p.child_id = pay.child_id AND p.user_id = ?
       WHERE pay.id = ?`,
    )
    .get(userId, paymentId);
}

async function createPaypalOrderForPayment(user, paymentId) {
  if (!paypal.isConfigured()) {
    const err = new Error("PayPal is not configured on the server.");
    err.status = 503;
    throw err;
  }

  const pay = await paymentOwnedByUser(Number(paymentId), user.id);
  if (!pay) {
    const err = new Error("Payment not found.");
    err.status = 404;
    throw err;
  }
  if (pay.status === "paid") {
    const err = new Error("This payment was already completed.");
    err.status = 409;
    throw err;
  }
  if (pay.status !== "pending") {
    const err = new Error("This payment cannot be started.");
    err.status = 400;
    throw err;
  }

  const { orderId } = await paypal.createOrder({
    amountCents: pay.amountCents,
    currency: pay.currency || "USD",
    customId: `pay-${pay.id}`,
    description: pay.offeringTitle || "Bay Area Chess enrichment",
  });

  await getDb()
    .prepare(
      `UPDATE bac_payment SET provider_order_id = ?, updated_at = NOW() WHERE id = ?`,
    )
    .run(orderId, pay.id);

  return { orderId, paymentId: pay.id, amountCents: pay.amountCents };
}

async function capturePaypalOrderForPayment(user, { paymentId, orderId }) {
  if (!paypal.isConfigured()) {
    const err = new Error("PayPal is not configured on the server.");
    err.status = 503;
    throw err;
  }

  const pay = await paymentOwnedByUser(Number(paymentId), user.id);
  if (!pay) {
    const err = new Error("Payment not found.");
    err.status = 404;
    throw err;
  }
  if (pay.status === "paid") {
    return {
      paymentId: pay.id,
      registrationId: pay.registrationId,
      status: "confirmed",
      alreadyPaid: true,
    };
  }
  if (pay.status !== "pending") {
    const err = new Error("This payment cannot be captured.");
    err.status = 400;
    throw err;
  }

  const expectedOrder = String(orderId || "").trim();
  if (!expectedOrder) {
    const err = new Error("orderId is required.");
    err.status = 400;
    throw err;
  }
  if (pay.providerOrderId && pay.providerOrderId !== expectedOrder) {
    const err = new Error("PayPal order does not match this payment.");
    err.status = 400;
    throw err;
  }

  const captured = await paypal.captureOrder(expectedOrder);
  if (captured.status !== "COMPLETED" && !captured.captureId) {
    const err = new Error(`PayPal capture did not complete (${captured.status}).`);
    err.status = 502;
    throw err;
  }
  if (captured.capturedCents != null && captured.capturedCents !== pay.amountCents) {
    const err = new Error("Captured amount does not match the registration fee.");
    err.status = 502;
    throw err;
  }

  await getDb().tx(async (t) => {
    await t
      .prepare(
        `UPDATE bac_payment
         SET status = 'paid',
             provider_order_id = COALESCE(provider_order_id, ?),
             provider_txn_id = ?,
             paid_at = NOW(),
             updated_at = NOW()
         WHERE id = ?`,
      )
      .run(expectedOrder, captured.captureId, pay.id);

    await t
      .prepare(
        `UPDATE bac_child_enr_registration
         SET status = 'confirmed',
             confirmed_at = NOW(),
             amount_paid_cents = ?,
             updated_at = NOW()
         WHERE id = ?`,
      )
      .run(pay.amountCents, pay.registrationId);
  });

  return {
    paymentId: pay.id,
    registrationId: pay.registrationId,
    status: "confirmed",
    captureId: captured.captureId,
    alreadyPaid: false,
  };
}

module.exports = {
  createRegistration,
  createPaypalOrderForPayment,
  capturePaypalOrderForPayment,
};
