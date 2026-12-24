-- The manual shift-adjustment capability has been removed; drop its table.
-- Idempotent so it is safe whether or not 0070 was ever applied.
DROP TABLE IF EXISTS "WageAdjustment";
