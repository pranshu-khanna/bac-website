require("dotenv").config({ path: require("path").join(__dirname, ".env") });

const express = require("express");
const cors = require("cors");
const path = require("path");
const apiRoutes = require("./routes");
const { ping, close: closeDb } = require("./db/pg");
const { loadSecrets } = require("./services/loadSecrets");
const { ensureAdminSettingsTable } = require("./services/enrichmentAdminSettings");
const { startLeaderboardRefreshScheduler } = require("./services/leaderboardFetcher");

const app = express();
const PORT = process.env.PORT || 5001;
const CLIENT_URL = process.env.CLIENT_URL || "http://localhost:3000";

app.use(
  cors({
    origin: [CLIENT_URL, /^http:\/\/192\.168\.\d+\.\d+:\d+$/],
    credentials: true,
  }),
);
app.use(express.json());

// Asset store reads. The root comes from enr_admin_setting.asset_store_bucket_root
// (Admin → Settings → Asset Store):
//  - local folder  -> served straight from disk (dev stand-in for S3)
//  - s3://bucket   -> streamed from the private S3 bucket using the server's AWS credentials
const { getBucketRoot, isRemoteBucketRoot } = require("./services/localS3");
const s3Store = require("./services/s3Store");
const SAFE_ASSET_KEY = /^[A-Za-z0-9][A-Za-z0-9._\-/]{0,299}$/;

app.use("/api/s3", (req, res, next) => {
  const root = getBucketRoot();
  const s3Target = s3Store.parseS3Root(root);

  if (s3Target) {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const key = decodeURIComponent(req.path.replace(/^\/+/, ""));
    if (!SAFE_ASSET_KEY.test(key) || key.split("/").includes("..")) {
      return res.status(400).json({ error: "Invalid asset key" });
    }
    return s3Store
      .getObject(s3Target, key)
      .then((obj) => {
        res.set({
          "Content-Type": obj.ContentType || "application/octet-stream",
          "Cache-Control": "public, max-age=3600",
        });
        if (obj.ContentLength != null) res.set("Content-Length", String(obj.ContentLength));
        if (obj.ETag) res.set("ETag", obj.ETag);
        if (req.method === "HEAD") return res.end();
        obj.Body.on("error", () => res.destroy());
        return obj.Body.pipe(res);
      })
      .catch((err) => {
        if (err.name === "NoSuchKey" || err.$metadata?.httpStatusCode === 404) {
          return res.status(404).json({ error: "Not found" });
        }
        console.error("S3 asset read failed:", key, err.name, err.message);
        return res.status(502).json({ error: "Could not read asset" });
      });
  }

  if (!root || isRemoteBucketRoot(root)) {
    return res.status(404).json({ error: "Local asset store is not configured" });
  }
  return express.static(root, {
    fallthrough: false,
    index: false,
    maxAge: "1h",
  })(req, res, next);
});

app.use("/api", apiRoutes);

if (process.env.NODE_ENV === "production") {
  // Vite build output lives in client/dist (not create-react-app's client/build)
  const clientBuild = path.join(__dirname, "../../client/dist");
  app.use(express.static(clientBuild));
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api")) return next();
    res.sendFile(path.join(clientBuild, "index.html"));
  });
}

async function start() {
  // Pull secret settings from AWS Secrets Manager first (no-op unless SECRETS_MANAGER_SECRET_ID is set).
  await loadSecrets();
  // Fail fast if Aurora is unreachable / the IAM login is rejected, then warm the settings cache.
  await ping();
  await ensureAdminSettingsTable();
  // Index of school photos in the bucket (no-op for a local-folder root).
  s3Store.startSchoolAssetRefresh(getBucketRoot);

  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`API running on http://0.0.0.0:${PORT}`);
    startLeaderboardRefreshScheduler();
  });

  const shutdown = () => {
    server.close(() => closeDb().finally(() => process.exit(0)));
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

start().catch((err) => {
  console.error("API failed to start:", err.message);
  process.exit(1);
});
