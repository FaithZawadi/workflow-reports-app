-- Petty cash: the creator now picks a specific line manager to perform the first
-- "Checked" sign-off. Record who was selected so only they (or an admin) can check.
ALTER TABLE "PettyCash" ADD COLUMN IF NOT EXISTS "checkerId"   TEXT;
ALTER TABLE "PettyCash" ADD COLUMN IF NOT EXISTS "checkerName" TEXT;

CREATE INDEX IF NOT EXISTS "PettyCash_checkerId_idx" ON "PettyCash"("checkerId");
