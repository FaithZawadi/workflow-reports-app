-- Which shift this clock-in belongs to: DAY (first shift) or NIGHT (second).
-- Set at the clocking station by the manager; stays null for older events.
ALTER TABLE "ClockEvent" ADD COLUMN "shift" TEXT;
