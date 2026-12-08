-- Self details live on bac_parent_account (not a separate profile table).
-- Run as postgres on bac_web.

-- Allow a login-owned parent row before any child is linked.
ALTER TABLE bac_parent_account
  ALTER COLUMN child_id DROP NOT NULL;

DROP INDEX IF EXISTS idx_bac_parent_user_child;
CREATE UNIQUE INDEX IF NOT EXISTS idx_bac_parent_user_child
  ON bac_parent_account(user_id, child_id)
  WHERE user_id IS NOT NULL AND child_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_bac_parent_user_profile
  ON bac_parent_account(user_id)
  WHERE user_id IS NOT NULL AND child_id IS NULL;

-- Remove the unused separate profile table if it was created earlier.
DROP TABLE IF EXISTS bac_user_profile;
