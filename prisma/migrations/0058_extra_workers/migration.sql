-- "Extra" workers: casual helpers paid a set wage for a job rather than by hours
-- (e.g. offloading sand). They register like normal workers but carry a reason, a
-- wage and a payment-timing, and still clock in/out — each day present earns the
-- wage. A wage CHANGE needs Overall Project Manager approval; the initial wage
-- does not. Payments snapshot the wage/site/timing so past pay is never altered.

-- New senior role that approves extra-worker wage changes.
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'OVERALL_PROJECT_MANAGER' AFTER 'PROJECT_MANAGER';

-- Extra-worker fields on Worker.
ALTER TABLE "Worker"
  ADD COLUMN IF NOT EXISTS "kind"        TEXT NOT NULL DEFAULT 'CASUAL',
  ADD COLUMN IF NOT EXISTS "extraReason" TEXT,
  ADD COLUMN IF NOT EXISTS "extraWage"   DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "extraTiming" TEXT;

CREATE INDEX IF NOT EXISTS "Worker_kind_idx" ON "Worker"("kind");

-- One extra worker's earning for one day present.
CREATE TABLE IF NOT EXISTS "ExtraPayment" (
  "id"             TEXT NOT NULL,
  "workerId"       TEXT NOT NULL,
  "date"           TEXT NOT NULL,
  "wage"           DOUBLE PRECISION NOT NULL,
  "site"           TEXT,
  "timing"         TEXT,
  "paid"           BOOLEAN NOT NULL DEFAULT false,
  "paidAt"         TIMESTAMP(3),
  "paidById"       TEXT,
  "paidByName"     TEXT,
  "recordedById"   TEXT,
  "recordedByName" TEXT,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExtraPayment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ExtraPayment_workerId_date_key" ON "ExtraPayment"("workerId", "date");
CREATE INDEX IF NOT EXISTS "ExtraPayment_date_idx" ON "ExtraPayment"("date");
CREATE INDEX IF NOT EXISTS "ExtraPayment_paid_idx" ON "ExtraPayment"("paid");
CREATE INDEX IF NOT EXISTS "ExtraPayment_site_idx" ON "ExtraPayment"("site");

-- A requested change to an extra worker's wage, held until the Overall PM decides.
CREATE TABLE IF NOT EXISTS "ExtraWageChange" (
  "id"              TEXT NOT NULL,
  "workerId"        TEXT NOT NULL,
  "oldWage"         DOUBLE PRECISION,
  "newWage"         DOUBLE PRECISION NOT NULL,
  "reason"          TEXT,
  "status"          TEXT NOT NULL DEFAULT 'PENDING',
  "requestedById"   TEXT,
  "requestedByName" TEXT,
  "approvedById"    TEXT,
  "approvedByName"  TEXT,
  "approvedAt"      TIMESTAMP(3),
  "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExtraWageChange_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ExtraWageChange_status_idx" ON "ExtraWageChange"("status");
CREATE INDEX IF NOT EXISTS "ExtraWageChange_workerId_idx" ON "ExtraWageChange"("workerId");

-- Foreign keys.
ALTER TABLE "ExtraPayment"
  ADD CONSTRAINT "ExtraPayment_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "Worker"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExtraWageChange"
  ADD CONSTRAINT "ExtraWageChange_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "Worker"("id") ON DELETE CASCADE ON UPDATE CASCADE;
