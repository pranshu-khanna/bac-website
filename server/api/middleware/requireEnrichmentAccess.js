const { getUserForSession, publicUser } = require("../services/authService");
const { resolveEnrichmentAccess } = require("../services/coachAccess");
const { bearerToken } = require("./requireEnrichmentAdmin");

/**
 * Signed-in enrichment admin OR a coach with at least one assigned program.
 * Sets `req.user` and `req.access` (`{ isAdmin, coachIds }`). Handlers must scope coach requests themselves,
 * so use this only on routes that do (admin-only routes keep requireEnrichmentAdmin).
 */
async function requireEnrichmentAccess(req, res, next) {
  let user;
  let access;
  try {
    user = await getUserForSession(bearerToken(req));
    if (user) access = await resolveEnrichmentAccess(user);
  } catch (err) {
    console.error("requireEnrichmentAccess failed:", err);
    return res.status(500).json({ error: "Could not verify your session." });
  }
  if (!user) return res.status(401).json({ error: "Not signed in." });
  if (!access) {
    return res
      .status(403)
      .json({ error: "Enrichment access required. You are not assigned to any programs." });
  }
  req.user = publicUser(user);
  req.access = access;
  return next();
}

module.exports = { requireEnrichmentAccess };
