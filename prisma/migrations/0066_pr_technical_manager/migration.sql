-- Technician-raised purchase requests / MRFs are now checked FIRST by a specific
-- Technical Manager the technician selects, before the existing approval chain.
-- Add the new PENDING_TM stage and the selected-TM + TM-approval trail fields.

-- New first stage for technician requests (safe to ADD VALUE: not used in this tx).
ALTER TYPE "PrStatus" ADD VALUE IF NOT EXISTS 'PENDING_TM' AFTER 'PENDING';

ALTER TABLE "PurchaseRequest" ADD COLUMN IF NOT EXISTS "technicalManagerId"   TEXT;
ALTER TABLE "PurchaseRequest" ADD COLUMN IF NOT EXISTS "technicalManagerName" TEXT;
ALTER TABLE "PurchaseRequest" ADD COLUMN IF NOT EXISTS "techApprovedByName"   TEXT;
ALTER TABLE "PurchaseRequest" ADD COLUMN IF NOT EXISTS "techApprovedById"     TEXT;
ALTER TABLE "PurchaseRequest" ADD COLUMN IF NOT EXISTS "techApprovedAt"       TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "PurchaseRequest_technicalManagerId_idx" ON "PurchaseRequest"("technicalManagerId");
