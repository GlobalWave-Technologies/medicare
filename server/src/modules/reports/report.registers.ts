import { Prisma } from '../../generated/prisma/client.js'
import type { AdmissionRegisterFilters, PatientRegisterFilters, ReportRange } from './report.validation.js'
import { escapeLike, formatAge, fullName, lengthOfStay } from './report.format.js'
import { currentAdmissions } from './report.queries.js'

type Database = Prisma.TransactionClient
type Window = { skip: number; take: number } | null

// Name or number search, as on the Patients page: the whole text matches one field, or every word
// matches some field ("Ama Mensah"). A plain substring: LIKE wildcards are escaped.
function patientSearch(text: string): Prisma.PatientWhereInput {
  const fields = (value: string): Prisma.PatientWhereInput[] => {
    const contains = { contains: escapeLike(value), mode: 'insensitive' as const }
    return [{ patientNumber: contains }, { firstName: contains }, { middleName: contains }, { lastName: contains }]
  }
  const words = text.split(/\s+/).filter(Boolean).slice(0, 5)
  return { OR: [...fields(text), ...(words.length > 1 ? [{ AND: words.map((word) => ({ OR: fields(word) })) }] : [])] }
}
const sexWhere = (sex: PatientRegisterFilters['sex']): Prisma.PatientWhereInput => sex === undefined ? {} : { sex: sex === 'NOT_RECORDED' ? null : sex }
// The names of the filters in use (never their values) for the audit trail.
export const filterNames = (filters: Record<string, unknown>, names: readonly string[]) => names.filter((name) => filters[name] !== undefined)

// ---- Patient register --------------------------------------------------------------------------------
// Patients by registration date with identity and current admission status only: no complaints,
// diagnoses, clinical notes or medicines. Archived patients are included and marked.
const patientRow = { id: true, patientNumber: true, firstName: true, middleName: true, lastName: true, sex: true, dateOfBirth: true, createdAt: true, archivedAt: true,
  admissions: { where: { status: 'ADMITTED' as const }, select: { id: true }, take: 1 } } satisfies Prisma.PatientSelect
export function patientRegisterWhere(range: ReportRange, filters: PatientRegisterFilters): Prisma.PatientWhereInput {
  return { AND: [
    { createdAt: { gte: range.from, lt: range.to } }, sexWhere(filters.sex),
    filters.status === 'ADMITTED' ? { admissions: { some: { status: 'ADMITTED' } } } : filters.status === 'NOT_ADMITTED' ? { admissions: { none: { status: 'ADMITTED' } } } : {},
    filters.search ? patientSearch(filters.search) : {},
  ] }
}
export async function patientRegister(db: Database, range: ReportRange, filters: PatientRegisterFilters, window: Window, now: Date) {
  const where = patientRegisterWhere(range, filters)
  const total = await db.patient.count({ where })
  const rows = window === null || total ? await db.patient.findMany({ where, select: patientRow, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], ...(window ?? {}) }) : []
  return { total, rows: rows.map((patient) => ({
    patientNumber: patient.patientNumber, name: fullName(patient), sex: patient.sex,
    dateOfBirth: patient.dateOfBirth ? patient.dateOfBirth.toISOString().slice(0, 10) : null, age: formatAge(patient.dateOfBirth, now),
    registeredAt: patient.createdAt.toISOString(),
    status: patient.admissions.length ? 'ADMITTED' as const : patient.archivedAt ? 'ARCHIVED' as const : 'NOT_ADMITTED' as const,
  })) }
}
export type PatientRegisterRow = Awaited<ReturnType<typeof patientRegister>>['rows'][number]

// ---- Admissions and discharges -----------------------------------------------------------------------
// One row per admission (a readmission is a new row, never a new patient). Discharge notes are
// clinical and are not read here.
const admissionRow = { id: true, admissionNumber: true, roomNumber: true, status: true, admittedAt: true, dischargedAt: true, patientId: true,
  patient: { select: { patientNumber: true, firstName: true, middleName: true, lastName: true, sex: true } } } satisfies Prisma.AdmissionSelect
export function admissionRegisterWhere(range: ReportRange, filters: AdmissionRegisterFilters): Prisma.AdmissionWhereInput {
  const basis: Prisma.AdmissionWhereInput = filters.basis === 'current' ? { status: 'ADMITTED' }
    : filters.basis === 'discharged' ? { status: 'DISCHARGED', dischargedAt: { gte: range.from, lt: range.to } }
    : { admittedAt: { gte: range.from, lt: range.to } }
  return { AND: [basis, filters.status ? { status: filters.status } : {},
    filters.room ? { roomNumber: { contains: escapeLike(filters.room), mode: 'insensitive' } } : {},
    filters.sex === undefined ? {} : { patient: sexWhere(filters.sex) },
    filters.search ? { OR: [{ admissionNumber: { contains: escapeLike(filters.search), mode: 'insensitive' } }, { patient: patientSearch(filters.search) }] } : {}] }
}
const admissionOrder = (basis: AdmissionRegisterFilters['basis']): Prisma.AdmissionOrderByWithRelationInput[] =>
  basis === 'discharged' ? [{ dischargedAt: 'asc' }, { id: 'asc' }] : [{ admittedAt: 'asc' }, { id: 'asc' }]
export async function admissionRegister(db: Database, range: ReportRange, filters: AdmissionRegisterFilters, window: Window, now: Date) {
  const where = admissionRegisterWhere(range, filters)
  // Patients are counted once however many matching admissions they have (one EXISTS count).
  const [total, patients] = await Promise.all([db.admission.count({ where }), db.patient.count({ where: { admissions: { some: where } } })])
  const rows = window === null || total ? await db.admission.findMany({ where, select: admissionRow, orderBy: admissionOrder(filters.basis), ...(window ?? {}) }) : []
  // The period's own counts, whatever the filters: admissions and discharges in the period, and now.
  const [admittedInPeriod, dischargedInPeriod] = await Promise.all([
    db.admission.count({ where: { admittedAt: { gte: range.from, lt: range.to } } }),
    db.admission.count({ where: { status: 'DISCHARGED', dischargedAt: { gte: range.from, lt: range.to } } })])
  return {
    total, patients, summary: { admittedInPeriod, dischargedInPeriod, currentlyAdmitted: await currentAdmissions(db) },
    rows: rows.map((admission) => {
      const stay = lengthOfStay(admission.admittedAt, admission.dischargedAt ?? now)
      return { admissionNumber: admission.admissionNumber, patientNumber: admission.patient.patientNumber, name: fullName(admission.patient),
        sex: admission.patient.sex, room: admission.roomNumber, admittedAt: admission.admittedAt.toISOString(),
        dischargedAt: admission.dischargedAt?.toISOString() ?? null, status: admission.status, lengthOfStay: { ...stay, ongoing: !admission.dischargedAt } }
    }),
  }
}
export type AdmissionRegister = Awaited<ReturnType<typeof admissionRegister>>
export type AdmissionRegisterRow = AdmissionRegister['rows'][number]
