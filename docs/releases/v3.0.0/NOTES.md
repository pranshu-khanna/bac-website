## Summary

The enrichment backend is now **dynamic**. Until v2.3.0 every program, school, camp, club and page lived in static JavaScript files inside the repo, so any content change meant editing code, committing, deploying and restarting the API. In v3.0.0 all of that content lives in an **Aurora PostgreSQL** database, images live in **S3**, and a new **Administrator Portal** at `/admin/enrichment` lets staff create, edit, publish and archive programs from the browser. Changes show up on the public site immediately, with no deploy.

Coaches get a scoped version of the same portal: they sign in, and can edit only the programs they are assigned to.

## What changed in the backend

| | v2.3.0 (static) | v3.0.0 (dynamic) |
|---|---|---|
| Program, school, camp, club content | JS modules in the repo (~16,000 lines in `enrichmentMirroredPages.js`, `enrichmentPages.js`, `enrichmentSchools.js`) | Rows in 27 `enr_*` PostgreSQL tables; those three files are deleted |
| Changing a program | Edit code, commit, deploy, restart the API | Edit in the admin portal, click **Save**, live right away |
| Calendar, search, school map | Built from the static modules | Read from the database on each request (`enr_calendar_occurrences`, `enr_locations`, `enr_offerings`) |
| Program page body | Mirrored text in a JS file | One rich-text HTML body per page (`enr_page_paragraphs.body`) |
| Images | Local `s3_bucket/` folder | Private S3 bucket, streamed through `GET /api/s3/<key>` |
| Accounts and sessions | Local SQLite file | Aurora PostgreSQL (`users`, `sessions`) |
| Who can change content | Developers | Enrichment admins and assigned coaches, enforced by the API |

Live data behind the site today: **108 programs** (afterschool, camp, club, online, Rising Star, special, team), **65 locations** (51 school campuses with map coordinates and photos), **39 coaches**, **104 pages** and **976 calendar occurrences**.

### How a request works now

1. The public site calls `GET /api/enrichment`, `/calendar`, `/search`, `/pages/:slug` (plus `/pages/camp|event|special/:slug`) and `/coaches/:ref`.
2. The API (`enrichmentStore.js`) reads published offerings, schedules, locations and page bodies from PostgreSQL. Drafts and archived programs are never returned to the public.
3. Cover images, coach photos and school photos are served from S3 through the API, so the bucket can stay private.
4. Database access uses short-lived **IAM tokens** (no database password). On AWS the server uses its IAM role, so nothing expires.

## Highlights

### Administrator Portal (`/admin/enrichment`)
- Sidebar with **All Enrichments** (counts per type), **Create** (Afterschool, Camp, Club, Online, Rising Star, Special, Team), **Archived**, **Instructors**, **Locations** and **Settings**
- Table or card view, with search, status and term filters and sorting
- Create flow saves a **draft** first and **publishes** only when ready; published programs get a public URL and a **View on site** button

![All Enrichments](https://github.com/pranshu-khanna/bac-website/releases/download/v3.0.0/01-admin-all-enrichments.png)

### Edit everything from the browser
- **Basic Info**: title, season, skill levels, grades, dates and times, meeting days, location, price, instructors, cover image, page slug, home-page promotion
- **Page** tab: a rich-text body (bold, lists, links, images, alignment, HTML source) saved to the database and rendered on the public program page
- Cover images upload to S3, and **Archive** hides a program without deleting it

![Program editor](https://github.com/pranshu-khanna/bac-website/releases/download/v3.0.0/02-admin-program-editor.png)

![Page body editor](https://github.com/pranshu-khanna/bac-website/releases/download/v3.0.0/03-admin-page-body-editor.png)

What you edit is exactly what parents see:

![Public program page](https://github.com/pranshu-khanna/bac-website/releases/download/v3.0.0/05-public-program-page.png)

### Locations and instructors as managed data
- **Locations**: school campuses, camp venues, club venues and offices, with a map picker, search and per-location photos; the public school finder and camp map now read these rows
- **Instructors** (coaches): profile, photo, bio, specialties and email; public coach profiles are generated from the database

![Locations](https://github.com/pranshu-khanna/bac-website/releases/download/v3.0.0/04-admin-locations.png)

### Roles and coach access
- **Enrichment admins** can do everything in the portal. **Settings → User Roles** lists admins and lets you search other users to grant or remove the role. You can't remove your own admin role.
- **Coaches**: when someone signs in, their email is matched against the email on an `enr_coaches` record (which only an admin can add or edit). If it matches and the coach is assigned to programs, they get a limited portal:
  - sees only **My Programs**, the ones they are assigned to
  - can **edit content, archive, and manage Locations**
  - cannot create, publish, delete, change instructors or open Settings
- Every rule is enforced in the API (`requireEnrichmentAdmin` / `requireEnrichmentAccess`), not just hidden in the UI
- **Sign out** is in the menu under the user name at the top of the portal

### Asset store on S3
- Cover images, coach photos and school photos live in one private S3 bucket
- The bucket location is a database setting (**Settings → Asset Store**), so local development and production share it
- Optional `ASSET_PUBLIC_BASE_URL` serves images straight from a CDN instead of through the API

### Operations
- **Action logging**: Settings → Logging controls which admin buttons are recorded in `enr_action_logs`
- Database schema and a seed live in `server/api/db/` (`enrichment_schema.sql`, `enrichment_seed.sql`)
- New runbook `DEPLOYMENT_NOTES.md` covers the IAM role, Aurora, S3 and email for production

## Upgrade checklist

This release changes how the server is deployed. Read `DEPLOYMENT_NOTES.md` first.

1. Pull `v3.0.0`, then run `npm ci` in `server/api` and `client`
2. Make sure the Aurora PostgreSQL database has the schema applied (`server/api/db/enrichment_schema.sql`). The app user `bac_app` has no DDL rights by design, so apply schema changes with an admin database user
3. Create `server/api/.env` from `.env.example` and set `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER` and `AWS_REGION`
4. **On EC2, attach an IAM role** with `rds-db:connect` plus `s3:GetObject`, `s3:PutObject` and `s3:ListBucket` on the asset bucket, and **do not set `AWS_PROFILE`** on the server
5. Confirm **Settings → Asset Store** points at the S3 bucket (`s3://bucket`)
6. Grant yourself the enrichment admin role, and add coach emails on their instructor records so coaches can sign in
7. Restart the API
8. Smoke-test:
   - `/enrichment` shows programs, the calendar and the school finder from the database
   - `/admin/enrichment` loads for an admin and redirects to sign-in otherwise
   - Edit a draft program, save, publish it, and open it with **View on site**
   - Upload a cover image and confirm it loads from `/api/s3/...`
   - Sign in as a coach: only **My Programs** and **Locations** are visible, and Create/Settings are not

## Known limitations

- The admin **Dashboard** tiles and charts are still placeholder sample data; the sidebar counts, program lists and everything else in the portal are real
- The **Tournament Portal** is a "Coming soon" page; the tournament admin role exists but has no tools yet
- Child registration and checkout are not live; **Register Child** is disabled on program pages
- Coach access is matched by email, and email/password sign-ups are not email-verified yet, so someone could register with a coach's email address. Verifying emails (or limiting coach access to Google sign-in) is planned
- The home-page marketing copy (hero text, FAQs, related links) is still maintained in code
- Only admins can restore an archived program; coaches can archive but not restore

## Not included in this release

- Production `.env` secrets, `.pem` keys, local crawl scratch files and the local `s3_bucket/` folder (all git-ignored)
- Leaderboard cache refreshes
