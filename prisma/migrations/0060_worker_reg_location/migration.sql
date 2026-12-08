-- Record where each worker was registered: the device's GPS location at the time
-- of registration (parallels the clock-in location).
ALTER TABLE "Worker"
  ADD COLUMN IF NOT EXISTS "regLat" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "regLng" DOUBLE PRECISION;
