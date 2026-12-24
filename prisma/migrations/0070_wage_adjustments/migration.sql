-- Manual per-day shift adjustments for casual workers: remove a shift that
-- shouldn't be paid, or add one worked but not clocked (e.g. a double shift).
CREATE TABLE IF NOT EXISTS "WageAdjustment" (
  "id"         TEXT NOT NULL,
  "workerId"   TEXT NOT NULL,
  "day"        TEXT NOT NULL,
  "deltaUnits" DOUBLE PRECISION NOT NULL,
  "reason"     TEXT,
  "byId"       TEXT,
  "byName"     TEXT,
  "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WageAdjustment_pkey" PRIMARY KEY ("id")
);

DO $$ BEGIN
  ALTER TABLE "WageAdjustment"
    ADD CONSTRAINT "WageAdjustment_workerId_fkey"
    FOREIGN KEY ("workerId") REFERENCES "Worker"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE INDEX IF NOT EXISTS "WageAdjustment_workerId_day_idx" ON "WageAdjustment"("workerId", "day");
CREATE INDEX IF NOT EXISTS "WageAdjustment_day_idx" ON "WageAdjustment"("day");
