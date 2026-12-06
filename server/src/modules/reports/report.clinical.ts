import { Prisma } from '../../generated/prisma/client.js'
import { AppError } from '../../shared/errors/AppError.js'
import { EXPORT_LIMITS, assertExportSize, type ClinicalActivityFilters, type ReportRange } from './report.validation.js'
import { escapeLike, formatAge, fullName } from './report.format.js'

type Database = Prisma.TransactionClient
// Clinical reports read finalized records only (status REVIEWED): drafts are unfinished and can still
// change, and voided records are not clinical documentation. Every value comes from the stored record.
const staff = { select: { firstName: true, lastName: true, staffNumber: true } } as const
const patientSelect = { id: true, patientNumber: true, firstName: true, middleName: true, lastName: true, sex: true, dateOfBirth: true } as const
const admissionSelect = { id: true, admissionNumber: true, roomNumber: true, status: true, admittedAt: true, dischargedAt: true, dischargeNotes: true,
  dischargedBy: staff } as const
const recordSelect = {
  id: true, reference: true, status: true, occurredAt: true, reviewedAt: true, roomLabel: true, followUpAt: true,
  historySummary: true, clinicalNotes: true, treatmentPlan: true, clinician: staff, admissionId: true, admission: { select: admissionSelect },
  complaints: { select: { description: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
  diagnoses: { select: { description: true, code: true, notes: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
  medications: { select: { medicine: true, strength: true, dose: true, route: true, frequency: true, duration: true, notes: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
  amendments: { select: { reason: true, content: true, createdAt: true, author: staff }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
} as const satisfies Prisma.EncounterSelect
type StoredRecord = Prisma.EncounterGetPayload<{ select: typeof recordSelect }>
type StoredAdmission = Prisma.AdmissionGetPayload<{ select: typeof admissionSelect }>
type StoredPatient = Prisma.PatientGetPayload<{ select: typeof patientSelect }>
const staffName = (person: { firstName: string; lastName: string } | null) => person ? `${person.firstName} ${person.lastName}` : 'Not recorded'

const patientView = (patient: StoredPatient, now: Date) => ({ id: patient.id, patientNumber: patient.patientNumber, name: fullName(patient), sex: patient.sex,
  dateOfBirth: patient.dateOfBirth ? patient.dateOfBirth.toISOString().slice(0, 10) : null, age: formatAge(patient.dateOfBirth, now) })
const admissionView = (admission: StoredAdmission) => ({ id: admission.id, admissionNumber: admission.admissionNumber, room: admission.roomNumber,
  status: admission.status, admittedAt: admission.admittedAt.toISOString(), dischargedAt: admission.dischargedAt?.toISOString() ?? null,
  dischargeNotes: admission.dischargeNotes, dischargedBy: admission.dischargedBy ? staffName(admission.dischargedBy) : null })
const recordView = (record: StoredRecord) => ({ reference: record.reference, occurredAt: record.occurredAt.toISOString(),
  finalizedAt: record.reviewedAt?.toISOString() ?? null, clinician: staffName(record.clinician), room: record.roomLabel,
  followUpAt: record.followUpAt?.toISOString() ?? null, historySummary: record.historySummary, clinicalNotes: record.clinicalNotes, treatmentPlan: record.treatmentPlan,
  complaints: record.complaints.map((item) => item.description), diagnoses: record.diagnoses, medications: record.medications,
  amendments: record.amendments.map((item) => ({ reason: item.reason, content: item.content, createdAt: item.createdAt.toISOString(), author: staffName(item.author) })) })
export type ClinicalRecordView = ReturnType<typeof recordView>
export type ClinicalAdmissionView = ReturnType<typeof admissionView>
// Records are grouped by admission, in time order, so each stay is clearly separated.
function grouped(records: StoredRecord[]) {
  const groups: { admission: ClinicalAdmissionView | null; records: ClinicalRecordView[] }[] = []
  for (const record of records) {
    const last = groups.at(-1)
    if (last && (last.admission?.id ?? null) === (record.admission?.id ?? null)) last.records.push(recordView(record))
    else groups.push({ admission: record.admission ? admissionView(record.admission) : null, records: [recordView(record)] })
  }
  return groups
}
const finalized = { status: 'REVIEWED' } as const

async function storedPatient(db: Database, id: string) {
  const patient = await db.patient.findUnique({ where: { id }, select: patientSelect })
  if (!patient) throw new AppError(404, 'PATIENT_NOT_FOUND', 'Patient not found')
  return patient
}
// One finalized record.
export async function clinicalRecordReport(db: Database, id: string, now: Date) {
  const record = await db.encounter.findUnique({ where: { id }, select: { ...recordSelect, patientId: true } })
  if (!record) throw new AppError(404, 'ENCOUNTER_NOT_FOUND', 'Clinical record not found')
  if (record.status !== 'REVIEWED') throw new AppError(409, 'RECORD_NOT_FINALIZED', 'Only finalized clinical records can be exported')
  return { kind: 'record' as const, patient: patientView(await storedPatient(db, record.patientId), now), groups: grouped([record]), reference: record.reference }
}
// Every finalized record of one admission, with the admission's details.
export async function clinicalAdmissionReport(db: Database, id: string, now: Date) {
  const admission = await db.admission.findUnique({ where: { id }, select: { ...admissionSelect, patientId: true } })
  if (!admission) throw new AppError(404, 'ADMISSION_NOT_FOUND', 'Patient visit not found')
  const records = await db.encounter.findMany({ where: { admissionId: id, ...finalized }, select: recordSelect, orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }] })
  return { kind: 'admission' as const, patient: patientView(await storedPatient(db, admission.patientId), now),
    groups: records.length ? grouped(records) : [{ admission: admissionView(admission), records: [] }], reference: admission.admissionNumber }
}
// A patient's finalized records written in a period (at most one year, at most 100 records).
export async function clinicalHistoryReport(db: Database, patientId: string, range: ReportRange, now: Date) {
  const patient = await storedPatient(db, patientId)
  const where: Prisma.EncounterWhereInput = { patientId, ...finalized, occurredAt: { gte: range.from, lt: range.to } }
  assertExportSize(await db.encounter.count({ where }), EXPORT_LIMITS.clinicalHistory)
  const records = await db.encounter.findMany({ where, select: recordSelect, orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }] })
  return { kind: 'history' as const, patient: patientView(patient, now), groups: grouped(records), reference: null }
}
export type ClinicalReport = Awaited<ReturnType<typeof clinicalRecordReport | typeof clinicalAdmissionReport | typeof clinicalHistoryReport>>

// ---- Clinical activity register -------------------------------------------------------------------------
// Finalized records written in a period with a short summary: who, when, complaints, diagnoses and the
// medicines prescribed (names only). Narrative notes, history, plans and instructions are never included.
const activitySelect = { reference: true, occurredAt: true, reviewedAt: true, clinician: staff, admission: { select: { admissionNumber: true } },
  patient: { select: { patientNumber: true, firstName: true, middleName: true, lastName: true, sex: true, dateOfBirth: true } },
  complaints: { select: { description: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
  diagnoses: { select: { description: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
  medications: { select: { medicine: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
  _count: { select: { amendments: true } } } as const satisfies Prisma.EncounterSelect
export function clinicalActivityWhere(range: ReportRange, filters: ClinicalActivityFilters, principalId: string): Prisma.EncounterWhereInput {
  const text = filters.search
  const patientFields = (value: string): Prisma.PatientWhereInput[] => {
    const contains = { contains: escapeLike(value), mode: 'insensitive' as const }
    return [{ patientNumber: contains }, { firstName: contains }, { middleName: contains }, { lastName: contains }]
  }
  const words = text ? text.split(/\s+/).filter(Boolean).slice(0, 5) : []
  return { AND: [{ ...finalized, occurredAt: { gte: range.from, lt: range.to } }, filters.clinician === 'mine' ? { clinicianId: principalId } : {},
    text ? { OR: [{ reference: { contains: escapeLike(text), mode: 'insensitive' } }, { patient: { OR: patientFields(text) } },
      ...(words.length > 1 ? [{ patient: { AND: words.map((word) => ({ OR: patientFields(word) })) } }] : [])] } : {}] }
}
export async function clinicalActivity(db: Database, range: ReportRange, filters: ClinicalActivityFilters, principalId: string,
  window: { skip: number; take: number } | null) {
  const where = clinicalActivityWhere(range, filters, principalId)
  const total = await db.encounter.count({ where })
  const rows = window === null || total ? await db.encounter.findMany({ where, select: activitySelect, orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }], ...(window ?? {}) }) : []
  return { total, rows: rows.map((record) => ({
    reference: record.reference, occurredAt: record.occurredAt.toISOString(), finalizedAt: record.reviewedAt?.toISOString() ?? null,
    patientNumber: record.patient.patientNumber, patientName: fullName(record.patient), sex: record.patient.sex,
    // Age when the record was written.
    age: formatAge(record.patient.dateOfBirth, record.occurredAt), admissionNumber: record.admission?.admissionNumber ?? null,
    clinician: staffName(record.clinician), complaints: record.complaints.map((item) => item.description),
    diagnoses: record.diagnoses.map((item) => item.description), medicines: record.medications.map((item) => item.medicine), amendments: record._count.amendments,
  })) }
}
export type ClinicalActivityRow = Awaited<ReturnType<typeof clinicalActivity>>['rows'][number]
