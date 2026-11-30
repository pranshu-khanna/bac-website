const { getUserForSession, publicUser } = require("../services/authService");

function bearerToken(req) {
  const header = req.headers.authorization || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function isAdminYes(value) {
  return String(value || "").trim().toLowerCase() === "yes";
}

/** Require a signed-in user with is_enrichment_admin = "yes". */
async function requireEnrichmentAdmin(req, res, next) {
  let user;
  try {
    user = await getUserForSession(bearerToken(req));
  } catch (err) {
    console.error("requireEnrichmentAdmin failed:", err);
    return res.status(500).json({ error: "Could not verify your session." });
  }
  if (!user) {
    return res.status(401).json({ error: "Not signed in." });
  }
  if (!isAdminYes(user.is_enrichment_admin)) {
    return res.status(403).json({ error: "Enrichment admin access required." });
  }
  req.user = publicUser(user);
  return next();
}

module.exports = { requireEnrichmentAdmin, bearerToken };
