-- Some shifts need Managing Director approval before they count: a short shift
-- (clock-out within the first quarter, 2h) and a second/double shift in a day.
-- The flag lives on the shift's opening clock-in event.
ALTER TABLE "ClockEvent" ADD COLUMN "approvalStatus" TEXT;
ALTER TABLE "ClockEvent" ADD COLUMN "approvalReason" TEXT;
ALTER TABLE "ClockEvent" ADD COLUMN "approvedById" TEXT;
ALTER TABLE "ClockEvent" ADD COLUMN "approvedByName" TEXT;
ALTER TABLE "ClockEvent" ADD COLUMN "approvedAt" TIMESTAMP(3);
CREATE INDEX "ClockEvent_approvalStatus_idx" ON "ClockEvent"("approvalStatus");
