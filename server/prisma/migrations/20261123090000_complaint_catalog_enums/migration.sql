-- Phase 19H enum values, committed before the catalog migration (PostgreSQL refuses a new enum
-- value in the transaction that added it).
ALTER TYPE "AuditAction" ADD VALUE 'COMPLAINT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'COMPLAINT_DEACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'COMPLAINT_REACTIVATED';

ALTER TYPE "AuditEntityType" ADD VALUE 'COMPLAINT';
