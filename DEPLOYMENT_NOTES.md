# Production deployment notes (AWS)

Things that must be true before the site goes live on EC2. Written 2026-11-29 from what the code
actually does today. Items marked **(you)** can only be done in the AWS console / DNS, they cannot be
verified from the repo.

> `EC2_SETUP.md` is the older server runbook (Nginx, pm2, Google OAuth). It still describes SQLite and
> Gmail SMTP, so use it for the server steps and use **this file** for AWS access, the database, S3 and email.

---

## 1. AWS credentials: use an IAM role, not a login profile

**Why:** locally the API uses `AWS_PROFILE` (a browser login that expires; when it does, every database
call fails and `/api/enrichment` returns 500 with `CredentialsProviderError: Your session has expired`).
On EC2 the same code uses the instance's IAM role instead. Those credentials rotate automatically, so
nothing expires and nobody has to run `aws login`.

The code uses the standard AWS credential chain for both the database token (`server/api/db/pg.js`) and
S3 (`server/api/services/s3Store.js`). It only reads a named profile when `AWS_PROFILE` is set.

- [ ] **(you)** Create an IAM role for EC2 and attach it to the instance (instance profile).
- [ ] Give the role the permissions below.
- [ ] **Do NOT set `AWS_PROFILE`** in the production `.env` or pm2 environment. If it is set, the code
      looks for that profile on the server and fails.
- [ ] Set `AWS_REGION=us-east-2` in the production environment.

Example policy (replace the placeholders):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "AuroraIamLogin",
      "Effect": "Allow",
      "Action": "rds-db:connect",
      "Resource": "arn:aws:rds-db:us-east-2:<ACCOUNT_ID>:dbuser:<CLUSTER_RESOURCE_ID>/bac_app"
    },
    {
      "Sid": "AssetBucketObjects",
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject"],
      "Resource": "arn:aws:s3:::bac-web-assets-220354637693-us-east-2-an/*"
    },
    {
      "Sid": "AssetBucketList",
      "Effect": "Allow",
      "Action": "s3:ListBucket",
      "Resource": "arn:aws:s3:::bac-web-assets-220354637693-us-east-2-an"
    }
  ]
}
```

`<CLUSTER_RESOURCE_ID>` is the cluster's **Resource ID** (`cluster-XXXXXXXX…`) on the RDS console's
Configuration tab. It is not the cluster name.

## 2. Aurora PostgreSQL

- [ ] **(you)** Security group on the Aurora cluster allows inbound **5432 from the EC2 instance's security group**.
- [ ] IAM database authentication is enabled on the cluster, and the `bac_app` user has the `rds_iam`
      role. Both already work from the laptop, so they should only need re-checking if production uses a
      different cluster or database.
- [ ] Production `.env` has `PGHOST`, `PGPORT=5432`, `PGDATABASE=bac_web`, `PGUSER=bac_app`.
      Leave `DB_IAM_AUTH` and `PGSSL` unset (Aurora requires TLS and IAM tokens).
- [ ] `bac_app` has no DDL rights by design. Schema changes must be applied separately by an admin user.

## 3. S3 asset store (cover images, coach photos, school photos)

- [ ] Bucket: `bac-web-assets-220354637693-us-east-2-an` (private; the API proxies reads via `GET /api/s3/<key>`).
- [ ] The setting `enr_admin_setting.asset_store_bucket_root` (Admin, Settings, Asset Store) must be
      `s3://bac-web-assets-220354637693-us-east-2-an`. It lives in the database, so production already has
      it if it uses the same Aurora database. If production uses a different database, set it there.
- [ ] The 58 existing assets were uploaded with `server/api/db/postgres/upload-assets-to-s3.cjs`. They
      are already in the bucket, so there is no need to re-run it unless the bucket changes.
- [ ] **(you)** Recommended: turn **Block Public Access ON** for the bucket. It was left fully off. The app
      does not need public access because the API reads and writes with the role.
- [ ] Optional: set `ASSET_PUBLIC_BASE_URL=https://<cdn>` to serve images straight from a CDN instead of
      proxying through the API.

## 4. Contact form email (Amazon SES)

The form at `/#contact` posts to `POST /api/contact`. The API sends through SMTP (nodemailer,
`server/api/services/mailer.js`). With no SMTP settings, submissions fail with "Could not send your
message" (HTTP 502). The same mailer sends password-reset emails, so this affects login too.

- [ ] **(you)** SES: verify the sending domain (`bayareachess.com`) and add the DKIM and SPF DNS records.
- [ ] **(you)** SES: request **production access**. In the sandbox SES only delivers to verified addresses.
- [ ] **(you)** SES: create **SMTP credentials** (SES console, SMTP settings). These are not normal AWS keys.
- [ ] Production `.env`:
  - `SMTP_HOST=email-smtp.us-east-2.amazonaws.com` (use the region where SES is set up)
  - `SMTP_PORT=587`
  - `SMTP_USER=<SES SMTP username>` and `SMTP_PASS=<SES SMTP password>`
  - `SMTP_FROM="Bay Area Chess <no-reply@bayareachess.com>"` (must be on the verified domain)
  - `CONTACT_TO_EMAIL=<real inbox>`. It defaults to `info.studiva@gmail.com`, which `.env.example`
    calls a temporary test inbox. Choose the real address, for example `events@` or `ask@bayareachess.com`.
- [ ] Optional later: move the mailer to the SES API (`@aws-sdk/client-sesv2`) so the server uses the
      role and no SMTP password is stored. This needs a small code change.

## 5. Other production settings to double-check

- [ ] `CLIENT_URL` set to the public site URL (used in password-reset emails and the Google return).
- [ ] Google OAuth: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` set to the
      production callback, and the same URIs added in the Google Cloud console (see `EC2_SETUP.md` section 9).
- [ ] Calendar feed (Tournaments and Events): works with the default public ICS URL. Override only with
      `BAC_CALENDAR_ICS_URL`. The server needs outbound HTTPS to `calendar.google.com`.

## 6. Smoke test after deploy

- [ ] `curl https://<site>/api/enrichment` returns 200 (not 500).
- [ ] Server log has no `CredentialsProviderError`, `school asset listing refresh failed`, or
      `admin settings refresh failed`.
- [ ] A school photo or cover image loads (this proves S3 reads work).
- [ ] In Admin, upload a cover image on an offering and save it (this proves S3 writes work).
- [ ] Submit the contact form and confirm the email arrives in `CONTACT_TO_EMAIL`.
- [ ] Trigger a password reset and confirm the email arrives.
- [ ] `/#tournaments` shows the calendar with upcoming events.

## 7. If something breaks: symptoms and likely causes

| Symptom | Likely cause |
| --- | --- |
| `/api/enrichment` 500, `CredentialsProviderError` in the log | On a laptop: the `aws login` session expired, so run `aws login` again. On EC2: no IAM role attached, or `AWS_PROFILE` is set. |
| 500 with a Postgres "permission denied" or "PAM authentication failed" error | Role is missing `rds-db:connect`, wrong `<CLUSTER_RESOURCE_ID>` or username in the policy, or `bac_app` lacks `rds_iam`. |
| Database request times out | Aurora security group does not allow 5432 from the EC2 security group. |
| Images missing, or admin cover upload fails | Role is missing the S3 permissions, or the Asset Store setting is not `s3://...`. |
| Contact form says "Could not send your message" | `SMTP_*` not set, SES still in sandbox, or `SMTP_FROM` is not on a verified domain. |
