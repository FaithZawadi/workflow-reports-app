-- Purchase requests move from a single manager review to a three-stage approval
-- chain: Head of Department (a manager) -> Chief Finance Officer -> Managing
-- Director. New pending statuses and an approval trail per stage.
ALTER TYPE "PrStatus" ADD VALUE IF NOT EXISTS 'PENDING_HOD' AFTER 'PENDING';
ALTER TYPE "PrStatus" ADD VALUE IF NOT EXISTS 'PENDING_CFO' AFTER 'PENDING_HOD';
ALTER TYPE "PrStatus" ADD VALUE IF NOT EXISTS 'PENDING_MD' AFTER 'PENDING_CFO';

ALTER TABLE "PurchaseRequest"
  ADD COLUMN IF NOT EXISTS "hodApprovedByName" TEXT,
  ADD COLUMN IF NOT EXISTS "hodApprovedById"   TEXT,
  ADD COLUMN IF NOT EXISTS "hodApprovedAt"     TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "cfoApprovedByName" TEXT,
  ADD COLUMN IF NOT EXISTS "cfoApprovedById"   TEXT,
  ADD COLUMN IF NOT EXISTS "cfoApprovedAt"     TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "mdApprovedByName"  TEXT,
  ADD COLUMN IF NOT EXISTS "mdApprovedById"    TEXT,
  ADD COLUMN IF NOT EXISTS "mdApprovedAt"      TIMESTAMP(3);
