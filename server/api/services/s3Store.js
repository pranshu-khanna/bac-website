/**
 * Thin wrapper around the AWS SDK for the asset store when its root is `s3://bucket[/prefix]`.
 *
 * - Credentials: standard AWS chain (AWS_PROFILE locally, the task/instance role in AWS).
 * - Region: AWS_REGION (default us-east-2, where the bucket lives).
 * - The bucket stays private. The API uploads with PutObject and serves reads through
 *   GET /api/s3/<key> (see server.js), so the browser never needs direct bucket access.
 */
const { fromNodeProviderChain } = require("@aws-sdk/credential-providers");
const {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
} = require("@aws-sdk/client-s3");

const SCHOOL_REFRESH_MS = 60 * 1000;

let client = null;
function getClient() {
  if (!client) {
    client = new S3Client({
      region: process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || "us-east-2",
      credentials: fromNodeProviderChain(),
    });
  }
  return client;
}

/** `s3://bucket/some/prefix` → { bucket, prefix }; null for anything else. */
function parseS3Root(root) {
  const m = /^s3:\/\/([^/\s]+)\/?(.*)$/i.exec(String(root || "").trim());
  if (!m) return null;
  return { bucket: m[1], prefix: m[2].replace(/^\/+|\/+$/g, "") };
}

function fullKey(target, key) {
  return target.prefix ? `${target.prefix}/${key}` : key;
}

async function putObject(target, key, body, contentType) {
  await getClient().send(
    new PutObjectCommand({
      Bucket: target.bucket,
      Key: fullKey(target, key),
      Body: body,
      ContentType: contentType,
      CacheControl: "public, max-age=31536000, immutable",
    }),
  );
}

/** Returns the SDK response (Body is a readable stream); throws NoSuchKey when missing. */
function getObject(target, key) {
  return getClient().send(
    new GetObjectCommand({ Bucket: target.bucket, Key: fullKey(target, key) }),
  );
}

/** Every key under the root prefix, relative to the prefix. */
async function listKeys(target) {
  const keys = [];
  const stripLen = target.prefix ? target.prefix.length + 1 : 0;
  let token;
  do {
    // eslint-disable-next-line no-await-in-loop
    const res = await getClient().send(
      new ListObjectsV2Command({
        Bucket: target.bucket,
        Prefix: target.prefix ? `${target.prefix}/` : undefined,
        ContinuationToken: token,
      }),
    );
    for (const o of res.Contents || []) keys.push(o.Key.slice(stripLen));
    token = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (token);
  return keys;
}

/** Throws a readable error if the bucket can't be reached with the current credentials. */
async function assertAccessible(target) {
  try {
    await getClient().send(
      new ListObjectsV2Command({
        Bucket: target.bucket,
        Prefix: target.prefix ? `${target.prefix}/` : undefined,
        MaxKeys: 1,
      }),
    );
  } catch (err) {
    const e = new Error(
      `Cannot access s3://${target.bucket}: ${err.name || "error"} - ${err.message || err}`,
    );
    e.status = 400;
    throw e;
  }
}

/* ---- school photo lookup -------------------------------------------------------------------
 * School images are found by slug (`<slug>/school.jpg|png|svg…`). Local roots check the disk
 * synchronously; for S3 we keep a listing of the bucket in memory so that lookup stays sync.
 */
let schoolFiles = new Map(); // slug -> Set(file names)
let schoolTimer = null;

async function refreshSchoolAssets(root) {
  const target = parseS3Root(root);
  if (!target) {
    schoolFiles = new Map();
    return;
  }
  const next = new Map();
  for (const key of await listKeys(target)) {
    const parts = key.split("/");
    if (parts.length !== 2 || !parts[1]) continue; // <slug>/<file> only
    if (!next.has(parts[0])) next.set(parts[0], new Set());
    next.get(parts[0]).add(parts[1]);
  }
  schoolFiles = next;
}

/** Keep the school-photo listing fresh. `getRoot` is read on each tick so settings changes apply. */
function startSchoolAssetRefresh(getRoot) {
  const tick = () =>
    refreshSchoolAssets(getRoot()).catch((err) =>
      console.warn("school asset listing refresh failed:", err.message),
    );
  tick();
  if (!schoolTimer) {
    schoolTimer = setInterval(tick, SCHOOL_REFRESH_MS);
    schoolTimer.unref();
  }
}

/** First candidate file name that exists for the slug in the bucket listing, or null. */
function findSchoolFile(slug, candidates) {
  const files = schoolFiles.get(slug);
  if (!files) return null;
  return candidates.find((name) => files.has(name)) || null;
}

module.exports = {
  parseS3Root,
  putObject,
  getObject,
  listKeys,
  assertAccessible,
  refreshSchoolAssets,
  startSchoolAssetRefresh,
  findSchoolFile,
};
