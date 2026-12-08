-- Enrichment checkout: link parents to login users; store PayPal order ids.
-- Run as postgres (or table owner) on database bac_web.

ALTER TABLE bac_parent_account
  ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_bac_parent_user ON bac_parent_account(user_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_bac_parent_user_child
  ON bac_parent_account(user_id, child_id)
  WHERE user_id IS NOT NULL;

ALTER TABLE bac_payment
  ADD COLUMN IF NOT EXISTS provider_order_id TEXT;

CREATE INDEX IF NOT EXISTS idx_bac_payment_provider_order ON bac_payment(provider_order_id);
