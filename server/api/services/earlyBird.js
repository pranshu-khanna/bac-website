/**
 * Early-bird pricing for enrichment offerings.
 * mode "manual": charge early_bird_cents through early_bird_until (inclusive, Pacific).
 */
const TZ = "America/Los_Angeles";

function todayPacific() {
  return new Date().toLocaleDateString("en-CA", { timeZone: TZ });
}

function dateOnly(value) {
  if (value == null || value === "") return null;
  const s = String(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

function bad(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

/** Normalize admin form fields. Returns DB column values. */
function parseEarlyBird(payload, feeCents) {
  const mode = String(payload.earlyBirdMode || "").trim().toLowerCase();
  if (!mode || mode === "none") {
    return { mode: null, cents: null, until: null };
  }

  if (mode !== "manual") {
    throw bad("Early-bird pricing is a set price, or None.");
  }

  const until = dateOnly(payload.earlyBirdUntil);
  if (!until) throw bad("Choose the date the early-bird price is available through.");

  const raw = payload.earlyBirdCents;
  if (raw == null || raw === "") throw bad("Enter an early-bird price, or turn early bird off.");
  const cents = Number(raw);
  if (!Number.isInteger(cents) || cents < 0) throw bad("Early-bird price must be a dollar amount.");
  if (feeCents != null && Number.isFinite(Number(feeCents)) && cents >= Number(feeCents)) {
    throw bad("Early-bird price must be less than the regular price.");
  }
  return { mode: "manual", cents, until };
}

/**
 * @param {object} row offering fields (camelCase or snake_case)
 */
function earlyBirdState(row, today = todayPacific()) {
  const regular =
    row.feeCents != null
      ? Number(row.feeCents)
      : row.fee_cents != null
        ? Number(row.fee_cents)
        : null;
  const mode = row.earlyBirdMode || row.early_bird_mode || null;
  const until = dateOnly(row.earlyBirdUntil || row.early_bird_until);

  if (
    regular == null ||
    !Number.isFinite(regular) ||
    mode !== "manual" ||
    !until ||
    today > until
  ) {
    return { active: false, chargeCents: regular, regularCents: regular, until, mode };
  }

  const cents = row.earlyBirdCents ?? row.early_bird_cents;
  if (cents == null) {
    return { active: false, chargeCents: regular, regularCents: regular, until, mode };
  }
  const charge = Number(cents);
  return {
    active: charge < regular,
    chargeCents: charge < regular ? charge : regular,
    regularCents: regular,
    until,
    mode,
  };
}

function money(cents) {
  return `$${(Number(cents) / 100).toFixed(2).replace(/\.00$/, "")}`;
}

function formatUntil(until) {
  if (!until) return "";
  const [y, m, d] = until.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Public fee label when early bird is active; otherwise null so the stored fee text is kept. */
function earlyBirdFeeText(state) {
  if (!state?.active) return null;
  const until = state.until ? ` through ${formatUntil(state.until)}` : "";
  return `${money(state.chargeCents)} early bird${until} (regular ${money(state.regularCents)})`;
}

module.exports = {
  parseEarlyBird,
  earlyBirdState,
  earlyBirdFeeText,
  todayPacific,
};
