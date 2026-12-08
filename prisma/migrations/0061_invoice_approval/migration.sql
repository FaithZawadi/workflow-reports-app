-- Invoices now require approval before issuing: a draft is approved by the Chief
-- Finance Officer, then the Managing Director, and only then may be issued to the
-- client. After MD approval a responsible person may optionally be assigned.
ALTER TYPE "InvoiceStatus" ADD VALUE IF NOT EXISTS 'PENDING_CFO' AFTER 'DRAFT';
ALTER TYPE "InvoiceStatus" ADD VALUE IF NOT EXISTS 'PENDING_MD' AFTER 'PENDING_CFO';
ALTER TYPE "InvoiceStatus" ADD VALUE IF NOT EXISTS 'APPROVED' AFTER 'PENDING_MD';

ALTER TABLE "Invoice"
  ADD COLUMN IF NOT EXISTS "cfoApprovedByName" TEXT,
  ADD COLUMN IF NOT EXISTS "cfoApprovedById"   TEXT,
  ADD COLUMN IF NOT EXISTS "cfoApprovedAt"     TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "mdApprovedByName"  TEXT,
  ADD COLUMN IF NOT EXISTS "mdApprovedById"    TEXT,
  ADD COLUMN IF NOT EXISTS "mdApprovedAt"      TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "approvalComment"   TEXT,
  ADD COLUMN IF NOT EXISTS "assignedToName"    TEXT,
  ADD COLUMN IF NOT EXISTS "assignedToId"      TEXT,
  ADD COLUMN IF NOT EXISTS "assignedAt"        TIMESTAMP(3);
