import { Prisma } from '../../generated/prisma/client.js'
import { buildTimeBuckets, countNumber, rangeDto } from './report.dto.js'
import { admissionActivity, currentAdmissions, patientActivity } from './report.queries.js'
import type { ReportRange } from './report.validation.js'

type Database = Prisma.TransactionClient
export type SexCounts = { male: number; female: number; notRecorded: number }
export type RankedComplaint = { name: string; count: number; active: boolean }
export type ManagementReport = Awaited<ReturnType<typeof managementReport>>

// Percent of a total, one decimal place; no percentage of nothing.
export const percent = (count: number, total: number) => total ? Math.round((count / total) * 1000) / 10 : null

// Patients by sex: those registered in the period, and the patient of each admission in the period.
// NULL is "Not recorded" (registered before sex was recorded); it is reported as such, never guessed.
async function sexCounts(db: Database, range: ReportRange) {
  const from = range.from.toISOString(), to = range.to.toISOString()
  const rows = await db.$queryRaw<Array<{ metric: 'registrations' | 'admissions'; sex: 'MALE' | 'FEMALE' | null; count: bigint }>>(Prisma.sql`
    SELECT 'registrations' AS metric, "sex"::text AS sex, count(*) AS count FROM "Patient"
      WHERE "createdAt" >= ${from}::timestamptz AND "createdAt" < ${to}::timestamptz GROUP BY 2
    UNION ALL
    SELECT 'admissions' AS metric, p."sex"::text AS sex, count(*) AS count FROM "Admission" a JOIN "Patient" p ON p."id" = a."patientId"
      WHERE a."admittedAt" >= ${from}::timestamptz AND a."admittedAt" < ${to}::timestamptz GROUP BY 2`)
  const empty = (): SexCounts => ({ male: 0, female: 0, notRecorded: 0 })
  const result = { registrations: empty(), admissions: empty() }
  for (const row of rows) result[row.metric][row.sex === 'MALE' ? 'male' : row.sex === 'FEMALE' ? 'female' : 'notRecorded'] = countNumber(row.count)
  return result
}

// Complaints recorded on clinical records written in the period (drafts and finalized; voided
// records excluded), counted per record. A catalog complaint is counted by its entry, including one
// deactivated since. A complaint typed before the catalog is counted under the catalog entry of the
// same name only when the names are identical apart from capitals and spacing; any other typed text
// is counted in one "free text" figure and never listed (it could describe an individual patient).
// Complaints only: nothing is inferred about diagnoses.
async function complaintCounts(db: Database, range: ReportRange) {
  const from = range.from.toISOString(), to = range.to.toISOString()
  // Performance (Phase 19I): catalog complaints are counted by their link, and only complaints typed
  // before the catalog (no link) are matched by name. Matching every row by a normalised name made a
  // year-long report spend most of its time on regular expressions. Records with complaints are
  // counted in the same pass instead of one lookup per record.
  const rows = await db.$queryRaw<Array<{ name: string | null; active: boolean | null; count: bigint; records: bigint }>>(Prisma.sql`
    WITH recorded AS (
      SELECT ec."encounterId", ec."complaintId", ec."description" FROM "EncounterComplaint" ec
      JOIN "Encounter" e ON e."id" = ec."encounterId"
      WHERE e."status" <> 'VOIDED' AND e."occurredAt" >= ${from}::timestamptz AND e."occurredAt" < ${to}::timestamptz)
    SELECT c."name" AS name, c."active" AS active, count(*) AS count, NULL::bigint AS records
      FROM recorded r JOIN "Complaint" c ON c."id" = r."complaintId" GROUP BY 1, 2
    UNION ALL
    SELECT m."name", m."active", count(*), NULL::bigint FROM recorded r
      LEFT JOIN "Complaint" m ON lower(m."name") = lower(regexp_replace(btrim(r."description"), '\\s+', ' ', 'g'))
      WHERE r."complaintId" IS NULL GROUP BY 1, 2
    UNION ALL
    SELECT NULL, NULL, 0, count(DISTINCT r."encounterId") FROM recorded r`)
  // A catalog complaint may be counted from both parts (linked, and typed earlier with the same name).
  const named = new Map<string, RankedComplaint>()
  let freeText = 0, recordsWithComplaints = 0
  for (const row of rows) {
    if (row.records !== null) { recordsWithComplaints = countNumber(row.records); continue }
    if (row.name === null) { freeText += countNumber(row.count); continue }
    const current = named.get(row.name)
    if (current) current.count += countNumber(row.count)
    else named.set(row.name, { name: row.name, count: countNumber(row.count), active: row.active ?? true })
  }
  const ranked = [...named.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
  const [records] = await db.$queryRaw<[{ records: bigint; finalized: bigint; drafts: bigint }]>(Prisma.sql`
    SELECT count(*) AS records, count(*) FILTER (WHERE e."status" = 'REVIEWED') AS finalized, count(*) FILTER (WHERE e."status" = 'DRAFT') AS drafts
    FROM "Encounter" e WHERE e."status" <> 'VOIDED' AND e."occurredAt" >= ${from}::timestamptz AND e."occurredAt" < ${to}::timestamptz`)
  return { ranked, freeText, total: ranked.reduce((sum, row) => sum + row.count, freeText),
    clinicalRecords: countNumber(records.records), finalizedRecords: countNumber(records.finalized), draftRecords: countNumber(records.drafts),
    recordsWithComplaints }
}

// A management report: aggregate counts for a period, ready to read on screen or export. It holds
// no patient names, numbers, notes, diagnoses or medicines, and nothing links a complaint to a person.
export async function managementReport(db: Database, range: ReportRange, now: Date) {
  const registrations = await patientActivity(db, range), admissions = await admissionActivity(db, range)
  const sex = await sexCounts(db, range), complaints = await complaintCounts(db, range)
  const byPeriod = new Map(registrations.series.map((row) => [row.period, row.registrations]))
  const series = admissions.series.map((row) => ({ period: row.period, registrations: byPeriod.get(row.period) ?? 0, admissions: row.admissions, discharges: row.discharges }))
  if (series.length !== buildTimeBuckets(range).length) throw new Error('Unexpected report series')
  const activity = { registrations: registrations.registrationsInRange, admissions: admissions.summary.admissionsInRange,
    discharges: admissions.summary.dischargesInRange, clinicalRecords: complaints.clinicalRecords,
    finalizedRecords: complaints.finalizedRecords, draftRecords: complaints.draftRecords, currentAdmissions: await currentAdmissions(db) }
  return {
    generatedAt: now.toISOString(), range: rangeDto(range), activity, sex,
    complaints: { ranked: complaints.ranked, freeText: complaints.freeText, total: complaints.total, recordsWithComplaints: complaints.recordsWithComplaints },
    series,
    // Nothing happened in the period (the current admissions figure is a snapshot, not activity).
    empty: !activity.registrations && !activity.admissions && !activity.discharges && !activity.clinicalRecords,
  }
}

// How each figure is counted, shown with the report on screen, in the PDF and in the CSV. Periods are
// Ghana calendar dates (GMT); "currently admitted" is a count at the moment the report is generated.
export const MANAGEMENT_DEFINITIONS = [
  ['Patients registered', 'Patients whose registration date is in the period, including patients archived since.'],
  ['Admissions', 'Admissions whose admission time is in the period. A readmission is a new admission, never a new registration.'],
  ['Discharges', 'Discharges whose discharge time is in the period, whenever the patient was admitted.'],
  ['Clinical records written', 'Records whose recorded time of care is in the period: finalized and draft are counted separately; voided records are excluded.'],
  ['Currently admitted', 'Patients in hospital when the report was generated. It does not depend on the period.'],
  ['Patient sex', 'Patients registered in the period, and the patient of each admission in the period. "Not recorded" means the patient was registered before sex was recorded; it is never guessed.'],
  ['Most common complaints', 'Complaints on clinical records written in the period (finalized and draft), counted once per record. Reported as recorded: no diagnosis is inferred.'],
] as const
