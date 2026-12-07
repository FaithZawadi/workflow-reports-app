-- Casual daily wages: the admin records how far wages have been paid per worker
-- ("paid through" a date). The daily-wages report then shows each shift-day as
-- paid (on or before the date) or unpaid. This only records payment; it never
-- changes the recorded attendance.
ALTER TABLE "Worker" ADD COLUMN IF NOT EXISTS "wagesPaidThrough" TEXT;
