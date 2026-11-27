-- Phase 19I: reports read clinical records by the time they were written across all patients (the
-- management report's complaint and record counts, the clinical activity register). The existing
-- indexes all start with a patient, admission or clinician, so a period query had to read every
-- record. Additive only. On a very large table, build it out of hours: it briefly blocks writes.
CREATE INDEX IF NOT EXISTS "Encounter_occurredAt_idx" ON "Encounter"("occurredAt");
