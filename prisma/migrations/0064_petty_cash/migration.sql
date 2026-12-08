-- Petty cash forms: Voucher (money spent) and Advance (money advanced), signed
-- off through a workflow: Prepared (creator) -> Checked -> CFO -> MD (Authorised).
CREATE TABLE IF NOT EXISTS "PettyCash" (
  "id"                TEXT NOT NULL,
  "number"            TEXT NOT NULL,
  "kind"              TEXT NOT NULL,
  "status"            TEXT NOT NULL DEFAULT 'DRAFT',
  "date"              TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "currency"          TEXT NOT NULL DEFAULT 'KES',
  "payeeName"         TEXT,
  "amount"            DOUBLE PRECISION NOT NULL DEFAULT 0,
  "amountInWords"     TEXT,
  "allocationAccount" TEXT,
  "particulars"       JSONB,
  "beingAdvanceFor"   TEXT,
  "preparedByName"    TEXT,
  "preparedById"      TEXT,
  "preparedAt"        TIMESTAMP(3),
  "checkedByName"     TEXT,
  "checkedById"       TEXT,
  "checkedAt"         TIMESTAMP(3),
  "cfoApprovedByName" TEXT,
  "cfoApprovedById"   TEXT,
  "cfoApprovedAt"     TIMESTAMP(3),
  "mdApprovedByName"  TEXT,
  "mdApprovedById"    TEXT,
  "mdApprovedAt"      TIMESTAMP(3),
  "declineComment"    TEXT,
  "createdById"       TEXT,
  "createdByName"     TEXT,
  "createdAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"         TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PettyCash_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PettyCash_number_key" ON "PettyCash"("number");
CREATE INDEX IF NOT EXISTS "PettyCash_kind_idx" ON "PettyCash"("kind");
CREATE INDEX IF NOT EXISTS "PettyCash_status_idx" ON "PettyCash"("status");
CREATE INDEX IF NOT EXISTS "PettyCash_createdAt_idx" ON "PettyCash"("createdAt");
CREATE INDEX IF NOT EXISTS "PettyCash_createdById_idx" ON "PettyCash"("createdById");
