const { getUserForSession, publicUser } = require("../services/authService");
const { bearerToken } = require("./requireEnrichmentAdmin");

/** Require any signed-in, email-verified user (session bearer token). */
async function requireUser(req, res, next) {
  let user;
  try {
    user = await getUserForSession(bearerToken(req));
  } catch (err) {
    console.error("requireUser failed:", err);
    return res.status(500).json({ error: "Could not verify your session." });
  }
  if (!user) return res.status(401).json({ error: "Not signed in." });
  req.user = publicUser(user);
  return next();
}

module.exports = { requireUser };
