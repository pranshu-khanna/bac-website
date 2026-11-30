/**
 * Program page helpers. Detail pages are loaded from SQLite (enr_pages);
 * this module only provides href rewriting helpers used by seed tooling
 * and a lightweight meta list from the store.
 */
const { listPageMeta, buildOfferingPageFallback } = require("../services/enrichmentStore");

function isIgnoredExternal(href) {
  if (!href) return false;
  const h = String(href).toLowerCase();
  return h.includes("docs.google.com") || h.includes("homeroom.com");
}

function isEnrichmentHost(href) {
  return typeof href === "string" && href.includes("enrichment.bayareachess.com");
}

function enrichmentPathToLocal(href) {
  if (!isEnrichmentHost(href) || isIgnoredExternal(href)) return null;
  try {
    const u = new URL(href);
    const path = u.pathname.replace(/\/+$/, "");
    if (!path || path === "/") return null;
    return `/enrichment${path}`;
  } catch {
    return null;
  }
}

function localHrefForCalendar(registerHref) {
  if (!registerHref) return null;
  const href = String(registerHref);
  // Already a local enrichment path (e.g. /enrichment/camp/…).
  if (href.startsWith("/enrichment/")) return href;
  return enrichmentPathToLocal(href);
}

async function resolveProgramPage(slug) {
  return await buildOfferingPageFallback(slug);
}

async function listProgramPageMeta() {
  return (await listPageMeta()).filter(
    (m) =>
      m.slug.includes("/") ||
      /^[A-Z]/.test(m.slug) ||
      /Fall|Spring|Winter|Block/i.test(m.slug),
  );
}

module.exports = {
  resolveProgramPage,
  listProgramPageMeta,
  localHrefForCalendar,
  enrichmentPathToLocal,
  isEnrichmentHost,
  isIgnoredExternal,
};
