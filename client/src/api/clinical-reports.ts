import { download, request } from './client'
import { count, generated, invalidResponse, record, type ReportRange } from './reports'
import { registerParams, type ExportLimits, type Pagination, type Sex } from './report-registers'

// Clinical reports (Phase 19I), for Medical Officers only: the clinical activity register (a summary
// of finalized records, never their narrative notes) and individual PDFs of finalized records. The
// server refuses every other role, drafts and voided records; nothing here is a permission check.
export type ClinicalActivityFilters = { clinician: 'all' | 'mine'; search?: string }
export type ClinicalActivityRow = { reference: string; occurredAt: string; finalizedAt: string | null; patientNumber: string; patientName: string; sex: Sex
  age: string; admissionNumber: string | null; clinician: string; complaints: string[]; diagnoses: string[]; medicines: string[]; amendments: number }
export type ClinicalActivity = { generatedAt: string; range: ReportRange; exportLimits: ExportLimits; total: number; rows: ClinicalActivityRow[]; pagination: Pagination }

const text = (value: unknown) => { if (typeof value !== 'string') throw invalidResponse(); return value }
const texts = (value: unknown) => { if (!Array.isArray(value)) throw invalidResponse(); return value.map(text) }
const timestamp = (value: unknown) => { const result = text(value); if (!Number.isFinite(Date.parse(result))) throw invalidResponse(); return result }

export const clinicalReportsApi = {
  async activity(query: { from: string; to: string; page: number; limit: number } & ClinicalActivityFilters, signal?: AbortSignal): Promise<ClinicalActivity> {
    const data = record(await request<unknown>(`/reports/clinical/activity?${registerParams(query)}`, { signal }))
    const page = record(data.pagination), limits = record(data.exportLimits)
    if (!Array.isArray(data.rows)) throw invalidResponse()
    return { ...generated(data), exportLimits: { csv: count(limits.csv) }, total: count(data.total),
      pagination: { page: count(page.page), limit: count(page.limit), total: count(page.total), totalPages: count(page.totalPages) },
      rows: data.rows.map((value) => {
        const row = record(value)
        if (row.sex !== null && row.sex !== 'MALE' && row.sex !== 'FEMALE') throw invalidResponse()
        return { reference: text(row.reference), occurredAt: timestamp(row.occurredAt), finalizedAt: row.finalizedAt === null ? null : timestamp(row.finalizedAt),
          patientNumber: text(row.patientNumber), patientName: text(row.patientName), sex: row.sex, age: text(row.age),
          admissionNumber: row.admissionNumber === null ? null : text(row.admissionNumber), clinician: text(row.clinician), complaints: texts(row.complaints),
          diagnoses: texts(row.diagnoses), medicines: texts(row.medicines), amendments: count(row.amendments) }
      }) }
  },
  exportActivity(query: { from: string; to: string } & ClinicalActivityFilters, signal?: AbortSignal) {
    return download(`/reports/clinical/activity/export?${registerParams({ ...query, format: 'csv' })}`, signal)
  },
  // Individual clinical PDFs: one finalized record, an admission's finalized records, or a patient's
  // finalized records written in a period. File names carry no patient name or diagnosis.
  exportRecord(encounterId: string, signal?: AbortSignal) {
    return download(`/reports/clinical/records/${encodeURIComponent(encounterId)}/export?format=pdf`, signal)
  },
  exportAdmission(admissionId: string, signal?: AbortSignal) {
    return download(`/reports/clinical/admissions/${encodeURIComponent(admissionId)}/export?format=pdf`, signal)
  },
  exportHistory(patientId: string, period: { from: string; to: string }, signal?: AbortSignal) {
    return download(`/reports/clinical/patients/${encodeURIComponent(patientId)}/export?${registerParams({ ...period, format: 'pdf' })}`, signal)
  },
}
