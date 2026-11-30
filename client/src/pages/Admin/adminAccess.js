/** Admin flag values are stored as the string "yes" on the users table. */
export function isAdminYes(value) {
  return String(value || "").trim().toLowerCase() === "yes";
}

export function isTournamentAdmin(user) {
  return isAdminYes(user?.is_tournament_admin);
}

export function isEnrichmentAdmin(user) {
  return isAdminYes(user?.is_enrichment_admin);
}

/**
 * A coach whose account email matches an active coach record that is assigned to at least one program.
 * The server computes this flag (/login/me); it only drives the UI, the API enforces access itself.
 */
export function isEnrichmentCoach(user) {
  return isAdminYes(user?.is_enrichment_coach);
}

/** May open the enrichment portal: full admin, or a coach limited to their assigned programs. */
export function canUseEnrichmentPortal(user) {
  return isEnrichmentAdmin(user) || isEnrichmentCoach(user);
}

export function isAnyAdmin(user) {
  return isTournamentAdmin(user) || canUseEnrichmentPortal(user);
}

/** Only allow same-origin relative paths for post-login redirect. */
export function safeNextPath(value, fallback = "/admin") {
  const next = String(value || "").trim();
  if (!next.startsWith("/") || next.startsWith("//")) return fallback;
  return next;
}
