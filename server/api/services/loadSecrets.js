/**
 * Optional: load secret settings from AWS Secrets Manager at startup.
 *
 * Set SECRETS_MANAGER_SECRET_ID to the secret's name (or ARN). The secret value must be a JSON object
 * of KEY: "value" pairs, for example { "GOOGLE_CLIENT_SECRET": "...", "SMTP_PASS": "..." }.
 *
 * - Nothing happens when SECRETS_MANAGER_SECRET_ID is not set (local development keeps using .env).
 * - A setting that is already defined in the environment (shell, pm2 or .env) is never replaced, so a
 *   stale copy in .env would win. Remove secret keys from .env once they live in the secret.
 * - If SECRETS_MANAGER_SECRET_ID is set but the secret cannot be read, startup fails on purpose rather
 *   than running with missing secrets.
 * - Only setting names are logged, never values.
 * - Use this for values that are read after startup (Google and SMTP settings). PORT, CLIENT_URL and
 *   similar values are read when the server file loads, so they must stay in .env.
 */
const KEY_PATTERN = /^[A-Z][A-Z0-9_]*$/;
// Process-level or AWS credential variables must never come from the secret.
const BLOCKED_PREFIXES = ["NODE_", "LD_", "DYLD_", "AWS_", "npm_"];
const BLOCKED_KEYS = new Set(["PATH", "HOME", "SHELL", "USER", "PWD"]);

function isAllowedKey(key) {
  if (!KEY_PATTERN.test(key) || BLOCKED_KEYS.has(key)) return false;
  return !BLOCKED_PREFIXES.some((prefix) => key.startsWith(prefix));
}

async function fetchSecretString(secretId) {
  const { SecretsManagerClient, GetSecretValueCommand } = require("@aws-sdk/client-secrets-manager");
  const { fromNodeProviderChain } = require("@aws-sdk/credential-providers");
  const client = new SecretsManagerClient({
    region: process.env.AWS_REGION || "us-east-2",
    credentials: fromNodeProviderChain(
      process.env.AWS_PROFILE ? { profile: process.env.AWS_PROFILE } : {},
    ),
  });
  const res = await client.send(new GetSecretValueCommand({ SecretId: secretId }));
  return res.SecretString;
}

/** @param {{ fetchSecret?: (id: string) => Promise<string | undefined> }} [options] */
async function loadSecrets({ fetchSecret = fetchSecretString } = {}) {
  const secretId = String(process.env.SECRETS_MANAGER_SECRET_ID || "").trim();
  if (!secretId) return { enabled: false, applied: [], skipped: [], rejected: [] };

  let values;
  try {
    const raw = await fetchSecret(secretId);
    values = JSON.parse(raw || "");
  } catch (err) {
    throw new Error(`Could not load settings from Secrets Manager (${err.name || "Error"}: ${err.message})`);
  }
  if (!values || typeof values !== "object" || Array.isArray(values)) {
    throw new Error("The Secrets Manager secret must be a JSON object of KEY: value pairs.");
  }

  const applied = [];
  const skipped = [];
  const rejected = [];
  for (const [key, value] of Object.entries(values)) {
    if (!isAllowedKey(key) || typeof value !== "string") {
      rejected.push(key);
      continue;
    }
    if (process.env[key] !== undefined && process.env[key] !== "") {
      skipped.push(key);
      continue;
    }
    process.env[key] = value;
    applied.push(key);
  }

  console.log(`Loaded ${applied.length} setting(s) from Secrets Manager: ${applied.join(", ") || "none"}`);
  if (skipped.length) {
    console.warn(
      `Secrets Manager: kept the existing value for ${skipped.join(", ")} (already set in the environment or .env).`,
    );
  }
  if (rejected.length) {
    console.warn(`Secrets Manager: ignored ${rejected.join(", ")} (not an allowed setting name or not text).`);
  }
  return { enabled: true, applied, skipped, rejected };
}

module.exports = { loadSecrets };
