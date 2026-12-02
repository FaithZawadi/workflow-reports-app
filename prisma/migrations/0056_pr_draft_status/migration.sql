-- A purchase request / MRF can be saved as a DRAFT before being submitted for
-- review. Drafts are editable by their creator (and admins).
ALTER TYPE "PrStatus" ADD VALUE IF NOT EXISTS 'DRAFT' BEFORE 'PENDING';
