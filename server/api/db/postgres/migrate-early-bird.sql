-- Early-bird pricing on enrichment offerings.
-- Run as postgres (or table owner) on database bac_web.
-- bac_app cannot run DDL.

ALTER TABLE enr_offerings
  ADD COLUMN IF NOT EXISTS early_bird_mode TEXT,
  ADD COLUMN IF NOT EXISTS early_bird_cents INTEGER,
  ADD COLUMN IF NOT EXISTS early_bird_until DATE;

-- Percent-off was removed; drop the column if an earlier run of this script added it.
ALTER TABLE enr_offerings
  DROP COLUMN IF EXISTS early_bird_percent;

ALTER TABLE enr_offerings
  DROP CONSTRAINT IF EXISTS enr_offerings_early_bird_mode_check;

ALTER TABLE enr_offerings
  ADD CONSTRAINT enr_offerings_early_bird_mode_check
  CHECK (early_bird_mode IS NULL OR early_bird_mode IN ('manual'));
