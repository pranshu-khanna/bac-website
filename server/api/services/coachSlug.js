/**
 * Public instructor URL slugs: "Alan Hung" -> "alan.hung".
 * Extra name parts are joined with hyphens: "WFM Bada Norovsambuu" -> "wfm.bada-norovsambuu".
 */

function slugPart(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function coachSlugBase(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  const first = slugPart(parts[0]) || "coach";
  const rest = slugPart(parts.slice(1).join(" "));
  return rest ? `${first}.${rest}` : first;
}

/** First free slug for `name` (adds -2, -3, … on collisions). */
async function uniqueCoachSlug(db, name, excludeId = null) {
  const base = coachSlugBase(name);
  const taken = db.prepare(`SELECT 1 FROM enr_coaches WHERE slug = ? AND id != ?`);
  let slug = base;
  for (let n = 2; await taken.get(slug, excludeId ?? -1); n += 1) {
    slug = `${base}-${n}`;
  }
  return slug;
}

module.exports = { coachSlugBase, uniqueCoachSlug };
