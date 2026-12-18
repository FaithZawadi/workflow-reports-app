-- Richer payment details on a purchase order: how it is paid and the
-- account / payee details to pay into.
ALTER TABLE "Lpo" ADD COLUMN IF NOT EXISTS "paymentMethod" TEXT;
ALTER TABLE "Lpo" ADD COLUMN IF NOT EXISTS "paymentAccount" TEXT;
