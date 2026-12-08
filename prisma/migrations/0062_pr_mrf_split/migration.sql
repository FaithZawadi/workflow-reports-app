-- Split material requisitions (MRF) from purchase requests (PR): same table, but
-- a docType marks which, each with its own approval chain and number series.
-- PR: Overall PM -> Procurement -> MD. MRF: CFO -> MD, with an optional
-- responsible-person assignment after MD. Existing rows default to "PR".
ALTER TABLE "PurchaseRequest"
  ADD COLUMN IF NOT EXISTS "docType"        TEXT NOT NULL DEFAULT 'PR',
  ADD COLUMN IF NOT EXISTS "assignedToName" TEXT,
  ADD COLUMN IF NOT EXISTS "assignedToId"   TEXT,
  ADD COLUMN IF NOT EXISTS "assignedAt"     TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "PurchaseRequest_docType_idx" ON "PurchaseRequest"("docType");
