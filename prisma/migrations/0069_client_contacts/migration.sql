-- Client reviewing contacts (supervisor / manager) registered by technicians
-- and approved by an approver before they are offered in the report form.
DO $$ BEGIN
  CREATE TYPE "ClientContactKind" AS ENUM ('SUPERVISOR', 'MANAGER');
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "ClientContact" (
  "id"               TEXT NOT NULL,
  "clientId"         TEXT NOT NULL,
  "kind"             "ClientContactKind" NOT NULL,
  "name"             TEXT NOT NULL,
  "email"            TEXT NOT NULL,
  "phone"            TEXT,
  "approvalStatus"   TEXT NOT NULL DEFAULT 'PENDING',
  "registeredById"   TEXT,
  "registeredByName" TEXT,
  "approverId"       TEXT,
  "approvedByName"   TEXT,
  "approvedAt"       TIMESTAMP(3),
  "approvalNote"     TEXT,
  "active"           BOOLEAN NOT NULL DEFAULT true,
  "createdAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ClientContact_pkey" PRIMARY KEY ("id")
);

DO $$ BEGIN
  ALTER TABLE "ClientContact"
    ADD CONSTRAINT "ClientContact_clientId_fkey"
    FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "ClientContact_clientId_kind_email_key"
  ON "ClientContact"("clientId", "kind", "email");
CREATE INDEX IF NOT EXISTS "ClientContact_clientId_approvalStatus_idx"
  ON "ClientContact"("clientId", "approvalStatus");
