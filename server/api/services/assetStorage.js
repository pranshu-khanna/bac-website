/**
 * Write-side of the asset store (cover images, etc.).
 *
 * The asset-store root comes from enr_admin_setting.asset_store_bucket_root:
 *  - local filesystem path  -> files are written under that directory and served at /api/s3/<key>
 *  - s3://bucket/prefix     -> uploaded to S3 with the AWS SDK (bucket stays private; reads are
 *                              proxied through /api/s3/<key>, or use ASSET_PUBLIC_BASE_URL if set)
 *  - https://cdn-or-bucket  -> uploaded to S3 (bucket from ASSET_S3_BUCKET), read back from that base URL
 *
 * Production S3 settings (server/api/.env):
 *   AWS_REGION, ASSET_S3_BUCKET (only needed for an https root), ASSET_S3_PREFIX (https root only),
 *   ASSET_PUBLIC_BASE_URL (optional, public read URL for an s3:// root).
 * Credentials use the standard AWS chain (instance role, AWS_ACCESS_KEY_ID/AWS_SECRET_ACCESS_KEY, ...).
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { getBucketRoot, isRemoteBucketRoot } = require("./localS3");
const s3Store = require("./s3Store");

const COVER_PREFIX = "offering-covers";
const MAX_COVER_BYTES = 5 * 1024 * 1024;
const MIME_EXT = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};
const COVER_KEY_RE = /^offering-covers\/[a-f0-9-]{36}\.(jpg|png|webp|gif)$/;
const COACH_PHOTO_PREFIX = "coach-photos";
const COACH_PHOTO_KEY_RE = /^coach-photos\/[a-f0-9-]{36}\.(jpg|png|webp|gif)$/;

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/** Detect the real image type from magic bytes (do not trust the client header alone). */
function sniffImageMime(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (buf.slice(0, 4).toString("ascii") === "RIFF" && buf.slice(8, 12).toString("ascii") === "WEBP") {
    return "image/webp";
  }
  const head = buf.slice(0, 6).toString("ascii");
  if (head === "GIF87a" || head === "GIF89a") return "image/gif";
  return null;
}

function remoteTarget(root) {
  const trimmed = String(root).trim().replace(/\/+$/, "");
  const region = process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || "us-east-2";

  const s3 = /^s3:\/\/([^/]+)\/?(.*)$/i.exec(trimmed);
  if (s3) {
    const bucket = s3[1];
    // The prefix is whatever is in the root (s3://bucket/prefix) so uploads, listing and the
    // /api/s3 proxy all agree.
    const prefix = (s3[2] || "").replace(/^\/+|\/+$/g, "");
    const publicBase = (
      process.env.ASSET_PUBLIC_BASE_URL ||
      `https://${bucket}.s3.${region}.amazonaws.com${prefix ? `/${prefix}` : ""}`
    ).replace(/\/+$/, "");
    return { bucket, prefix, region, publicBase };
  }

  let pathname = "";
  try {
    pathname = new URL(trimmed).pathname;
  } catch {
    pathname = "";
  }
  const bucket = process.env.ASSET_S3_BUCKET;
  if (!bucket) {
    throw httpError(
      500,
      "Asset store is a remote URL: set ASSET_S3_BUCKET (and AWS_REGION) in server/api/.env to enable uploads.",
    );
  }
  const prefix = (process.env.ASSET_S3_PREFIX ?? pathname).replace(/^\/+|\/+$/g, "");
  return { bucket, prefix, region, publicBase: trimmed };
}

/** Public URL for an asset key under the current asset-store root. */
function resolveAssetUrl(key) {
  if (!key) return null;
  const root = String(getBucketRoot() || "").trim();
  if (!root) return null;
  if (!isRemoteBucketRoot(root)) return `/api/s3/${key}`;
  // Private S3 bucket: the API streams it, unless a public/CDN base URL is configured.
  if (s3Store.parseS3Root(root) && !process.env.ASSET_PUBLIC_BASE_URL) return `/api/s3/${key}`;
  try {
    return `${remoteTarget(root).publicBase}/${key}`;
  } catch {
    return `${root.replace(/\/+$/, "")}/${key}`;
  }
}

async function putToS3(target, key, body, contentType) {
  await s3Store.putObject(target, key, body, contentType);
}

/**
 * Store an uploaded cover image. Returns { key, url } where key is relative to the asset-store root.
 */
async function saveCoverImage(buffer) {
  return saveImage(buffer, COVER_PREFIX);
}

/** Store an instructor photo under coach-photos/. Same storage path as cover images. */
async function saveCoachPhoto(buffer) {
  return saveImage(buffer, COACH_PHOTO_PREFIX);
}

async function saveImage(buffer, prefix) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw httpError(400, "No image received.");
  }
  if (buffer.length > MAX_COVER_BYTES) {
    throw httpError(413, "Image is larger than 5 MB.");
  }
  const mime = sniffImageMime(buffer);
  if (!mime) {
    throw httpError(415, "Only JPG, PNG, WebP or GIF images are allowed.");
  }

  const key = `${prefix}/${crypto.randomUUID()}.${MIME_EXT[mime]}`;
  const root = String(getBucketRoot() || "").trim();
  if (!root) throw httpError(500, "Asset store is not configured.");

  if (isRemoteBucketRoot(root)) {
    await putToS3(remoteTarget(root), key, buffer, mime);
  } else {
    const dest = path.join(root, key);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, buffer);
  }
  return { key, url: resolveAssetUrl(key) };
}

function isValidCoverKey(key) {
  return typeof key === "string" && COVER_KEY_RE.test(key);
}

function isValidCoachPhotoKey(key) {
  return typeof key === "string" && COACH_PHOTO_KEY_RE.test(key);
}

module.exports = {
  COVER_PREFIX,
  COACH_PHOTO_PREFIX,
  MAX_COVER_BYTES,
  MIME_EXT,
  saveCoverImage,
  saveCoachPhoto,
  resolveAssetUrl,
  isValidCoverKey,
  isValidCoachPhotoKey,
};
