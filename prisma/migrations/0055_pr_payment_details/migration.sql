-- Payment details for a purchase request / Material Requisition Form: how the
-- requested items are to be paid for. Shown on the MRF form and its PDF.
ALTER TABLE "PurchaseRequest" ADD COLUMN "paymentMode" TEXT;
ALTER TABLE "PurchaseRequest" ADD COLUMN "paymentTerms" TEXT;
ALTER TABLE "PurchaseRequest" ADD COLUMN "payeeName" TEXT;
ALTER TABLE "PurchaseRequest" ADD COLUMN "paymentAccount" TEXT;
