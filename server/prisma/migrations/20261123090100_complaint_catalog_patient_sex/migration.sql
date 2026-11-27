-- Phase 19H: the controlled complaint catalog that Medical Officers choose presenting complaints
-- from, the link from each new clinical-record complaint to its catalog entry, and patient sex.
-- Reviewed SQL: the case-insensitive unique name index, checks, triggers and the initial catalog
-- cannot be expressed in the Prisma schema, so never reproduce this with db push.
--
-- Additive only. No existing row is rewritten: complaints already written as free text keep their
-- text and stay valid (finalized ones remain untouched), and existing patients keep no recorded sex.

-- Sex as staff record it. Existing patients stay NULL ("Not recorded"): nothing is guessed from
-- names or other data. New registrations must choose Male or Female (enforced by the API).
CREATE TYPE "PatientSex" AS ENUM ('MALE', 'FEMALE');
ALTER TABLE "Patient" ADD COLUMN "sex" "PatientSex";

CREATE TABLE "Complaint" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(200) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Complaint_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Complaint_active_name_idx" ON "Complaint"("active", "name");

-- Names are stored trimmed, with single spaces and no control characters, and are unique ignoring
-- case: "Headache", "headache" and "HEADACHE" are the same complaint.
ALTER TABLE "Complaint" ADD CONSTRAINT "complaint_name_format" CHECK (
  length("name") BETWEEN 1 AND 200 AND "name" = btrim("name") AND "name" NOT LIKE '%  %' AND "name" !~ '[[:cntrl:]]');
CREATE UNIQUE INDEX "complaint_name_unique_ci" ON "Complaint" (lower("name"));

-- A catalog entry keeps its identity and name forever; only "active" changes (deactivate and
-- reactivate). Clinical records also keep their own copy of the name.
CREATE FUNCTION protect_complaint_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."id" <> OLD."id" OR NEW."name" <> OLD."name" THEN
    RAISE EXCEPTION 'A catalog complaint name is permanent' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER complaint_identity BEFORE UPDATE ON "Complaint"
  FOR EACH ROW EXECUTE FUNCTION protect_complaint_identity();
CREATE TRIGGER complaint_timestamps BEFORE UPDATE ON "Complaint"
  FOR EACH ROW EXECUTE FUNCTION maintain_row_timestamps();

ALTER TABLE "EncounterComplaint" ADD COLUMN "complaintId" UUID;
CREATE INDEX "EncounterComplaint_complaintId_idx" ON "EncounterComplaint"("complaintId");
-- RESTRICT: a complaint that was ever recorded can never be deleted from the catalog.
ALTER TABLE "EncounterComplaint" ADD CONSTRAINT "EncounterComplaint_complaintId_fkey" FOREIGN KEY ("complaintId") REFERENCES "Complaint"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- A new complaint must name a catalog entry, and "description" must be that entry's name: the
-- name as it was when recorded. Complaints written before the catalog have no entry; they can
-- still be read, and removed from a draft, but no complaint can be written without one. (The
-- existing draft-only trigger still refuses any change once the record is finalized.)
CREATE FUNCTION validate_encounter_complaint() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE catalog_name varchar;
BEGIN
  IF NEW."complaintId" IS NULL THEN
    RAISE EXCEPTION 'A complaint must name a catalog complaint' USING ERRCODE = '23514';
  END IF;
  SELECT "name" INTO catalog_name FROM "Complaint" WHERE "id" = NEW."complaintId";
  -- A missing entry is reported by the foreign key.
  IF catalog_name IS NOT NULL AND NEW."description" IS DISTINCT FROM catalog_name THEN
    RAISE EXCEPTION 'A complaint keeps its catalog complaint name' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER encounter_complaint_catalog BEFORE INSERT OR UPDATE OF "complaintId", "description" ON "EncounterComplaint"
  FOR EACH ROW EXECUTE FUNCTION validate_encounter_complaint();

-- The initial catalog: the client's list with consistent capitalisation, and "Lightheadedness"
-- for the supplied "Lightheadness" (same meaning, standard spelling). Re-running inserts nothing twice.
INSERT INTO "Complaint" ("name") VALUES
  ('Abdominal Pain'),
  ('Allergic Reaction'),
  ('Asthmatic Attack'),
  ('Boils/Rashes/Itches'),
  ('Burns'),
  ('Chest Pains'),
  ('Chills'),
  ('Cold/Running Nose'),
  ('Coughs'),
  ('Diarrhoea'),
  ('Earache'),
  ('Fever'),
  ('General Body Pain'),
  ('Headache'),
  ('Heartburns'),
  ('Lightheadedness'),
  ('Menstrual Pain'),
  ('Neck Pain'),
  ('Sore Throat'),
  ('Stomach Ache'),
  ('Ulcer'),
  ('Wounds')
ON CONFLICT ((lower("name"))) DO NOTHING;
