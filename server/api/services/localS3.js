const fs = require("fs");
const path = require("path");
const { getAssetStoreBucketRoot } = require("./enrichmentAdminSettings");
const { parseS3Root, findSchoolFile } = require("./s3Store");

const SCHOOL_ASSET_CANDIDATES = [
  "school.jpg",
  "school.jpeg",
  "school.png",
  "school.webp",
  "school.svg",
  "logo.png",
  "logo.jpg",
  "logo.svg",
];

function isSafeSlug(slug) {
  return typeof slug === "string" && /^[a-z0-9][a-z0-9_-]{0,79}$/i.test(slug);
}

/** Current asset-store root from enr_admin_setting (local path or public base URL). */
function getBucketRoot() {
  return getAssetStoreBucketRoot();
}

function isRemoteBucketRoot(root) {
  return /^https?:\/\//i.test(String(root || "").trim()) || /^s3:\/\//i.test(String(root || "").trim());
}

function schoolBucketDir(schoolSlug) {
  if (!isSafeSlug(schoolSlug)) return null;
  const root = getBucketRoot();
  if (!root || isRemoteBucketRoot(root)) return null;
  return path.join(root, schoolSlug);
}

/**
 * Resolve a school photo/logo for a location slug.
 * - Local path root: first matching file under <root>/<slug>/
 * - s3:// root: first matching file in the bucket (served via /api/s3/...)
 * - http(s) root: public URL using the preferred school.jpg key
 */
function resolveSchoolImageUrl(schoolSlug) {
  if (!isSafeSlug(schoolSlug)) return null;

  const root = String(getBucketRoot() || "").trim().replace(/\/+$/, "");
  if (!root) return null;

  // Private S3 bucket: served through the API (/api/s3/<key>); pick the file from the bucket listing.
  if (parseS3Root(root)) {
    const name = findSchoolFile(schoolSlug, SCHOOL_ASSET_CANDIDATES);
    return name ? `/api/s3/${schoolSlug}/${name}` : null;
  }

  if (isRemoteBucketRoot(root)) {
    // Prefer school.jpg for remote stores; callers can swap files in the bucket.
    return `${root}/${schoolSlug}/school.jpg`;
  }

  const dir = schoolBucketDir(schoolSlug);
  if (!dir || !fs.existsSync(dir)) return null;

  for (const name of SCHOOL_ASSET_CANDIDATES) {
    const full = path.join(dir, name);
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      return `/api/s3/${schoolSlug}/${name}`;
    }
  }
  return null;
}

module.exports = {
  SCHOOL_ASSET_CANDIDATES,
  getBucketRoot,
  resolveSchoolImageUrl,
  isSafeSlug,
  isRemoteBucketRoot,
};
