#!/usr/bin/env node
/**
 * One-off: copy the local asset folder (repo s3_bucket/) into the S3 asset bucket, keeping the same
 * keys (e.g. offering-covers/<uuid>.jpg, coach-photos/<uuid>.png, <school-slug>/school.svg).
 * Objects that already exist in the bucket are skipped, so it is safe to re-run.
 *
 * Usage (from server/api):
 *   node db/postgres/upload-assets-to-s3.cjs s3://bac-web-assets-220354637693-us-east-2-an [--dry-run] [--set-root]
 *
 *   --dry-run   list what would be uploaded, upload nothing
 *   --set-root  after uploading, point enr_admin_setting.asset_store_bucket_root at the bucket
 *
 * Optional: LOCAL_ASSET_DIR=/path/to/folder (default: <repo>/s3_bucket)
 */
require("dotenv").config({ path: require("path").join(__dirname, "../../.env") });
const fs = require("fs");
const path = require("path");

const { parseS3Root, putObject, listKeys, assertAccessible } = require("../../services/s3Store");

const MIME = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
};

function walk(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, base));
    else if (entry.isFile() && MIME[path.extname(entry.name).toLowerCase()]) {
      out.push({ full, key: path.relative(base, full).split(path.sep).join("/") });
    }
  }
  return out;
}

(async () => {
  const args = process.argv.slice(2);
  const rootArg = args.find((a) => a.startsWith("s3://"));
  const dryRun = args.includes("--dry-run");
  const target = parseS3Root(rootArg);
  if (!target) {
    console.error("Usage: node db/postgres/upload-assets-to-s3.cjs s3://bucket[/prefix] [--dry-run] [--set-root]");
    process.exit(2);
  }

  const localDir = path.resolve(
    process.env.LOCAL_ASSET_DIR || path.join(__dirname, "../../../../s3_bucket"),
  );
  if (!fs.existsSync(localDir)) {
    console.error(`Local asset folder not found: ${localDir}`);
    process.exit(2);
  }

  await assertAccessible(target);
  const existing = new Set(await listKeys(target));
  const files = walk(localDir);
  const todo = files.filter((f) => !existing.has(f.key));
  console.log(
    `${files.length} local files, ${existing.size} already in s3://${target.bucket}, ${todo.length} to upload${dryRun ? " (dry run)" : ""}`,
  );

  let done = 0;
  const queue = [...todo];
  async function worker() {
    while (queue.length) {
      const f = queue.shift();
      if (dryRun) {
        console.log("  would upload", f.key);
      } else {
        // eslint-disable-next-line no-await-in-loop
        await putObject(target, f.key, fs.readFileSync(f.full), MIME[path.extname(f.full).toLowerCase()]);
      }
      done += 1;
      if (!dryRun && done % 25 === 0) console.log(`  uploaded ${done}/${todo.length}`);
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  console.log(dryRun ? "Dry run finished." : `Uploaded ${done} file(s).`);

  if (args.includes("--set-root") && !dryRun) {
    const { getDb, close } = require("../pg");
    await getDb()
      .prepare(
        `INSERT INTO enr_admin_setting (setting_name, setting_value) VALUES ('asset_store_bucket_root', ?)
         ON CONFLICT (setting_name) DO UPDATE SET setting_value = excluded.setting_value`,
      )
      .run(rootArg.replace(/\/+$/, ""));
    await close();
    console.log(`asset_store_bucket_root -> ${rootArg}`);
  }
})().catch((err) => {
  console.error("FAILED:", err.message);
  process.exit(1);
});
