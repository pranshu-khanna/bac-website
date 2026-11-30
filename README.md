# bac-website

Bay Area Chess full-stack website (React client + Express API).

## Structure

```
server/api/          Express API, controllers, routes, SQLite
client/              React app (Vite), components, pages, SCSS
s3_bucket/           Optional local asset folder for offline dev (git-ignored; normally S3 is used)
```

## Clean machine setup

From the repo root:

```bash
# 1) Install API + client dependencies (uses package-lock.json via npm install)
npm run install:all

# 2) Start API (port 5001) and client (port 3000)
npm run dev:api
npm run dev:client
# or both: ./start_local.sh
```

Open http://localhost:3000

**Do not delete or omit lockfiles.** Commit and deploy with:

- `client/package.json` + `client/package-lock.json`
- `server/api/package.json` + `server/api/package-lock.json`

On a new machine / CI / EC2, prefer:

```bash
cd server/api && npm ci
cd ../../client && npm ci
```

`npm ci` installs the exact versions from the lockfiles (including TipTap).

## Client packages (enrichment admin editor)

The Create Afterschool → Page → Body editor uses **TipTap**. These are listed in
`client/package.json` and locked in `client/package-lock.json`:

| Package | Role |
|---|---|
| `@tiptap/react` | React bindings |
| `@tiptap/starter-kit` | Bold, italic, lists, headings, blockquote, … |
| `@tiptap/extension-link` | Hyperlinks |
| `@tiptap/extension-image` | Inline images |
| `@tiptap/extension-placeholder` | Empty-state hint |
| `@tiptap/extension-text-align` | Left / center / right / justify |
| `@tiptap/pm` | ProseMirror peer |

Editor UI: `client/src/pages/Admin/EnrichmentRichTextEditor.jsx`

If TipTap is missing after a clone, run `npm install` (or `npm ci`) in `client/`.

## Enrichment assets (S3)

Cover images, coach photos and school photos live in a private S3 bucket. The location is the
`enr_admin_setting.asset_store_bucket_root` setting (Admin → Enrichment → Settings → Asset Store),
stored in the database, so **local dev and production use the same bucket**. The API streams objects
through `/api/s3/<key>`.

- Local dev needs AWS credentials with `s3:GetObject/PutObject/ListBucket` (same `AWS_PROFILE` used
  for the database). Uploads made locally land in the same bucket production reads from.
- A fresh database can be seeded with `ASSET_STORE_ROOT=s3://bucket[/prefix]` in `server/api/.env`.
- Fully offline dev: set the setting to a local folder (the git-ignored `s3_bucket/`); files are
  served from disk.

## Enrichment page body storage

Program page HTML body is stored as **one row per page** in
`enr_page_paragraphs.body`. Tables `enr_page_fields` and `enr_page_links` were
removed; existing DBs migrate on API boot via
`server/api/db/migratePageBodyHtml.js`.

## Development shortcuts

```bash
npm run install:all
npm run dev:api    # API on :5001
npm run dev:client # React on :3000
```

More deploy notes: [DEPLOYMENT.txt](DEPLOYMENT.txt), [EC2_SETUP.md](EC2_SETUP.md).
