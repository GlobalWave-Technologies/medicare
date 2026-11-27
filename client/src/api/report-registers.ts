import { download, request } from './client'
import { count, generated, invalidResponse, record, type ExportFormat, type ReportRange } from './reports'

// Detailed operational reports (Phase 19I) for Administrators and Records Officers: the patient
// register and the admissions and discharges register. Unlike the aggregate reports they identify
// patients, so they hold identity and admission facts only: never complaints, diagnoses, notes,
// medicines or discharge notes. The server checks every permission; these only shape requests.
export type Sex = 'MALE' | 'FEMALE' | null
export type SexFilter = 'MALE' | 'FEMALE' | 'NOT_RECORDED'
type Period = { from: string; to: string }
type Page = { page: number; limit: number }
export type Pagination = { page: number; limit: number; total: number; totalPages: number }
export type ExportLimits = { csv: number; pdf?: number }

export type PatientRegisterFilters = { sex?: SexFilter; status?: 'ADMITTED' | 'NOT_ADMITTED'; search?: string }
export type PatientRegisterRow = { patientNumber: string; name: string; sex: Sex; dateOfBirth: string | null; age: string; registeredAt: string
  status: 'ADMITTED' | 'NOT_ADMITTED' | 'ARCHIVED' }
export type PatientRegister = { generatedAt: string; range: ReportRange; exportLimits: ExportLimits; total: number; rows: PatientRegisterRow[]; pagination: Pagination }

export type AdmissionBasis = 'admitted' | 'discharged' | 'current'
export type AdmissionRegisterFilters = { basis: AdmissionBasis; status?: 'ADMITTED' | 'DISCHARGED'; sex?: SexFilter; room?: string; search?: string }
export type AdmissionRegisterRow = { admissionNumber: string; patientNumber: string; name: string; sex: Sex; room: string; admittedAt: string; dischargedAt: string | null
  status: 'ADMITTED' | 'DISCHARGED'; lengthOfStay: { minutes: number; hours: number; text: string; ongoing: boolean } }
export type AdmissionRegister = { generatedAt: string; range: ReportRange; exportLimits: ExportLimits; total: number; patients: number
  summary: { admittedInPeriod: number; dischargedInPeriod: number; currentlyAdmitted: number }; rows: AdmissionRegisterRow[]; pagination: Pagination }

const text = (value: unknown) => { if (typeof value !== 'string') throw invalidResponse(); return value }
const optionalText = (value: unknown) => value === null ? null : text(value)
const sex = (value: unknown): Sex => { if (value !== null && value !== 'MALE' && value !== 'FEMALE') throw invalidResponse(); return value }
const timestamp = (value: unknown) => { const result = text(value); if (!Number.isFinite(Date.parse(result))) throw invalidResponse(); return result }
function oneOf<T extends string>(value: unknown, allowed: readonly T[]) { if (!allowed.includes(value as T)) throw invalidResponse(); return value as T }
function list<T>(value: unknown, map: (row: Record<string, unknown>) => T) { if (!Array.isArray(value)) throw invalidResponse(); return value.map((row) => map(record(row))) }
function pagination(value: unknown): Pagination {
  const row = record(value)
  return { page: count(row.page), limit: count(row.limit), total: count(row.total), totalPages: count(row.totalPages) }
}
function limits(value: unknown): ExportLimits {
  const row = record(value)
  return { csv: count(row.csv), ...(row.pdf === undefined ? {} : { pdf: count(row.pdf) }) }
}
// Only defined filters are sent; the period always is.
export function registerParams(values: Record<string, string | number | undefined>) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(values)) if (value !== undefined && value !== '') params.set(key, String(value))
  return params.toString()
}

export const registersApi = {
  async patientRegister(query: Period & PatientRegisterFilters & Page, signal?: AbortSignal): Promise<PatientRegister> {
    const data = record(await request<unknown>(`/reports/patient-register?${registerParams(query)}`, { signal }))
    return { ...generated(data), exportLimits: limits(data.exportLimits), total: count(data.total), pagination: pagination(data.pagination),
      rows: list(data.rows, (row) => ({ patientNumber: text(row.patientNumber), name: text(row.name), sex: sex(row.sex), dateOfBirth: optionalText(row.dateOfBirth),
        age: text(row.age), registeredAt: timestamp(row.registeredAt), status: oneOf(row.status, ['ADMITTED', 'NOT_ADMITTED', 'ARCHIVED'] as const) })) }
  },
  exportPatientRegister(query: Period & PatientRegisterFilters, format: ExportFormat, signal?: AbortSignal) {
    return download(`/reports/patient-register/export?${registerParams({ ...query, format })}`, signal)
  },
  async admissionRegister(query: Period & AdmissionRegisterFilters & Page, signal?: AbortSignal): Promise<AdmissionRegister> {
    const data = record(await request<unknown>(`/reports/admission-register?${registerParams(query)}`, { signal }))
    const summary = record(data.summary)
    return { ...generated(data), exportLimits: limits(data.exportLimits), total: count(data.total), patients: count(data.patients), pagination: pagination(data.pagination),
      summary: { admittedInPeriod: count(summary.admittedInPeriod), dischargedInPeriod: count(summary.dischargedInPeriod), currentlyAdmitted: count(summary.currentlyAdmitted) },
      rows: list(data.rows, (row) => {
        const stay = record(row.lengthOfStay)
        if (typeof stay.ongoing !== 'boolean' || typeof stay.hours !== 'number') throw invalidResponse()
        return { admissionNumber: text(row.admissionNumber), patientNumber: text(row.patientNumber), name: text(row.name), sex: sex(row.sex), room: text(row.room),
          admittedAt: timestamp(row.admittedAt), dischargedAt: row.dischargedAt === null ? null : timestamp(row.dischargedAt), status: oneOf(row.status, ['ADMITTED', 'DISCHARGED'] as const),
          lengthOfStay: { minutes: count(stay.minutes), hours: stay.hours, text: text(stay.text), ongoing: stay.ongoing } }
      }) }
  },
  exportAdmissionRegister(query: Period & AdmissionRegisterFilters, format: ExportFormat, signal?: AbortSignal) {
    return download(`/reports/admission-register/export?${registerParams({ ...query, format })}`, signal)
  },
}
