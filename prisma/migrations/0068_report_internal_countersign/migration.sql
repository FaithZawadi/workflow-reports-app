-- Client-first report review: after the client supervisor and client manager
-- approve, the report waits for a QSL manager to countersign before it is final.
ALTER TYPE "ReportStatus" ADD VALUE IF NOT EXISTS 'PENDING_INTERNAL' AFTER 'PENDING_MANAGER';
