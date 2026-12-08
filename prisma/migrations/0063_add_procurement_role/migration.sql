-- The PROCUREMENT_MANAGER role was referenced throughout the code (LPO/PR
-- approval chains, assignable roles) but was never added to the Role enum, so
-- assigning it to a user failed ("procurement role not saving"). Add it.
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'PROCUREMENT_MANAGER' AFTER 'TECHNICAL_MANAGER';
