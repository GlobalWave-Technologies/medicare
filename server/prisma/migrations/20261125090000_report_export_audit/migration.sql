-- Phase 19I: report exports are audited. Each kind of export has its own action (so Staff Activity can
-- describe it without reading metadata), refused export attempts are recorded, and exports that are
-- not about one record use the new REPORT entity type. Additive only: no existing row changes.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'MANAGEMENT_REPORT_EXPORTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PATIENT_REGISTER_EXPORTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'ADMISSIONS_REPORT_EXPORTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'CLINICAL_REPORT_EXPORTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'CLINICAL_ACTIVITY_EXPORTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'REPORT_EXPORT_DENIED';
ALTER TYPE "AuditEntityType" ADD VALUE IF NOT EXISTS 'REPORT';

-- The audit metadata allowlist (checked by the "audit_metadata_allowlist" constraint) gains the export
-- fields: which report, its scope and format, how many rows, the period dates and the names of the
-- filters used. Every value is a fixed word, a whole number or a date: never a name, a search text or
-- report contents. All earlier rules are unchanged, so every existing audit row stays valid.
CREATE OR REPLACE FUNCTION audit_metadata_is_safe(value jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF value IS NULL THEN RETURN true; END IF;
  IF jsonb_typeof(value) <> 'object' THEN RETURN false; END IF;
  IF (value - 'source' - 'changedFields' - 'audience' - 'recipientCount'
      - 'report' - 'scope' - 'format' - 'rows' - 'periodStart' - 'periodEnd' - 'filters') <> '{}'::jsonb THEN RETURN false; END IF;
  IF NOT (value ? 'source') OR jsonb_typeof(value->'source') <> 'string'
     OR value->>'source' NOT IN ('CLI', 'API', 'SYSTEM') THEN RETURN false; END IF;
  IF value ? 'changedFields' THEN
    IF jsonb_typeof(value->'changedFields') <> 'array' THEN RETURN false; END IF;
    IF jsonb_array_length(value->'changedFields') > 6 THEN RETURN false; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(value->'changedFields') AS item
      WHERE jsonb_typeof(item) <> 'string' OR item #>> '{}' NOT IN
      ('role', 'status', 'demographics', 'schedule', 'clinicalRecord', 'readAt', 'medications')) THEN RETURN false; END IF;
  END IF;
  IF (value ? 'audience') <> (value ? 'recipientCount') THEN RETURN false; END IF;
  IF value ? 'audience' THEN
    IF jsonb_typeof(value->'audience') <> 'string' OR value->>'audience' NOT IN ('ALL', 'ROLE') THEN RETURN false; END IF;
    IF jsonb_typeof(value->'recipientCount') <> 'number' THEN RETURN false; END IF;
    IF (value->>'recipientCount')::numeric NOT BETWEEN 1 AND 10000
      OR trunc((value->>'recipientCount')::numeric) <> (value->>'recipientCount')::numeric THEN RETURN false; END IF;
  END IF;
  IF value ? 'report' AND (jsonb_typeof(value->'report') <> 'string'
     OR value->>'report' NOT IN ('MANAGEMENT', 'PATIENT_REGISTER', 'ADMISSIONS', 'CLINICAL', 'CLINICAL_ACTIVITY')) THEN RETURN false; END IF;
  IF value ? 'scope' AND (jsonb_typeof(value->'scope') <> 'string' OR value->>'scope' NOT IN ('RECORD', 'ADMISSION', 'HISTORY')) THEN RETURN false; END IF;
  IF value ? 'format' AND (jsonb_typeof(value->'format') <> 'string' OR value->>'format' NOT IN ('PDF', 'CSV')) THEN RETURN false; END IF;
  IF value ? 'rows' THEN
    IF jsonb_typeof(value->'rows') <> 'number' THEN RETURN false; END IF;
    IF (value->>'rows')::numeric NOT BETWEEN 0 AND 1000000
      OR trunc((value->>'rows')::numeric) <> (value->>'rows')::numeric THEN RETURN false; END IF;
  END IF;
  IF value ? 'periodStart' AND (jsonb_typeof(value->'periodStart') <> 'string' OR value->>'periodStart' !~ '^\d{4}-\d{2}-\d{2}$') THEN RETURN false; END IF;
  IF value ? 'periodEnd' AND (jsonb_typeof(value->'periodEnd') <> 'string' OR value->>'periodEnd' !~ '^\d{4}-\d{2}-\d{2}$') THEN RETURN false; END IF;
  IF value ? 'filters' THEN
    IF jsonb_typeof(value->'filters') <> 'array' THEN RETURN false; END IF;
    IF jsonb_array_length(value->'filters') > 6 THEN RETURN false; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(value->'filters') AS item
      WHERE jsonb_typeof(item) <> 'string' OR item #>> '{}' NOT IN
      ('sex', 'status', 'search', 'room', 'basis', 'clinician')) THEN RETURN false; END IF;
  END IF;
  RETURN true;
END;
$$;
