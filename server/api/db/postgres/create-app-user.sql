-- Dedicated, least-privilege login for the API (IAM authentication only).
-- Run once as the admin user, connected to the bac_web database:
--   PGUSER=postgres PGDATABASE=bac_web node server/api/db/postgres/run-sql.cjs server/api/db/postgres/create-app-user.sql
--
-- bac_app can read/write rows but cannot change the schema (no CREATE/ALTER/DROP/TRUNCATE).
-- Schema changes are applied by the admin user from versioned SQL files in db/postgres/.
-- It has no password: it can only log in with an IAM token (rds_iam role), and the caller's
-- IAM identity needs  rds-db:connect  on  arn:aws:rds-db:<region>:<account>:dbuser:<cluster-resource-id>/bac_app

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bac_app') THEN
    CREATE ROLE bac_app LOGIN;
  END IF;
END $$;

GRANT rds_iam TO bac_app;

GRANT CONNECT ON DATABASE bac_web TO bac_app;
GRANT USAGE ON SCHEMA public TO bac_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO bac_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO bac_app;

-- Tables/sequences the admin user creates later are covered automatically.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO bac_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO bac_app;

-- No object creation for anyone but the owner.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
