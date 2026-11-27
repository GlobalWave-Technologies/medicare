import { z } from 'zod'
import { timezoneTimestamp } from '../../shared/validation/timestamp.js'
import { AppError } from '../../shared/errors/AppError.js'

export const DAY_MS = 86400000
export const MAX_RANGE_DAYS = 366
export const MAX_BUCKETS = 367
// The dashboard chart shows daily points: at most one month (31 days), last 7 days by default.
export const DASHBOARD_MAX_DAYS = 31
export const DASHBOARD_DEFAULT_DAYS = 7
export const reportBucketSchema = z.enum(['day', 'week', 'month'])
export type ReportBucket = z.infer<typeof reportBucketSchema>
const rangeFields = { from: timezoneTimestamp.optional(), to: timezoneTimestamp.optional() }
const paired = (value: { from?: string; to?: string }) => (value.from === undefined) === (value.to === undefined)
export const dashboardQuerySchema = z.object(rangeFields).strict().refine(paired)
export const reportQuerySchema = z.object({ ...rangeFields, bucket: reportBucketSchema.default('day') }).strict().refine(paired)
export type ReportQuery = z.infer<typeof reportQuerySchema>
// The management report as a file: PDF for reading, printing and meetings; CSV for spreadsheets.
export const managementExportSchema = z.object({ ...rangeFields, bucket: reportBucketSchema.default('day'), format: z.enum(['pdf', 'csv']) }).strict().refine(paired)
export interface ReportRange { from: Date; to: Date; bucket: ReportBucket }

// Detailed reports (Phase 19I). Filters are validated strictly; search text is a plain substring.
const search = z.string().trim().min(1).max(100).optional()
const page = { page: z.coerce.number().int().min(1).max(100000).default(1), limit: z.coerce.number().int().min(1).max(100).default(25) }
const sex = z.enum(['MALE', 'FEMALE', 'NOT_RECORDED']).optional()
export const patientRegisterQuerySchema = z.object({ ...rangeFields, sex, status: z.enum(['ADMITTED', 'NOT_ADMITTED']).optional(), search, ...page }).strict().refine(paired)
export const patientRegisterExportSchema = z.object({ ...rangeFields, sex, status: z.enum(['ADMITTED', 'NOT_ADMITTED']).optional(), search, format: z.enum(['pdf', 'csv']) }).strict().refine(paired)
export type PatientRegisterFilters = Omit<z.infer<typeof patientRegisterQuerySchema>, 'page' | 'limit'>
// Admissions: those admitted in the period, those discharged in the period, or everyone in hospital now.
const admissionFields = { ...rangeFields, basis: z.enum(['admitted', 'discharged', 'current']).default('admitted'),
  status: z.enum(['ADMITTED', 'DISCHARGED']).optional(), sex, room: z.string().trim().min(1).max(100).optional(), search }
export const admissionRegisterQuerySchema = z.object({ ...admissionFields, ...page }).strict().refine(paired)
export const admissionRegisterExportSchema = z.object({ ...admissionFields, format: z.enum(['pdf', 'csv']) }).strict().refine(paired)
export type AdmissionRegisterFilters = Omit<z.infer<typeof admissionRegisterQuerySchema>, 'page' | 'limit'>
// Clinical activity: finalized records written in the period, everyone's or the Medical Officer's own.
const activityFields = { ...rangeFields, clinician: z.enum(['all', 'mine']).default('all'), search }
export const clinicalActivityQuerySchema = z.object({ ...activityFields, ...page }).strict().refine(paired)
export const clinicalActivityExportSchema = z.object({ ...activityFields, format: z.literal('csv') }).strict().refine(paired)
export type ClinicalActivityFilters = Omit<z.infer<typeof clinicalActivityQuerySchema>, 'page' | 'limit'>
export const clinicalPdfSchema = z.object({ format: z.literal('pdf').default('pdf') }).strict()
export const clinicalHistorySchema = z.object({ from: timezoneTimestamp, to: timezoneTimestamp, format: z.literal('pdf').default('pdf') }).strict()
export const reportIdSchema = z.uuid()

// The most rows one download may hold. A larger result is refused with the count, never cut short.
// PDFs are for reading and printing (2,000 rows is about 45 pages); larger lists belong in a CSV.
export const EXPORT_LIMITS = { patientRegister: 5000, admissions: 5000, pdfRows: 2000, clinicalActivity: 2000, clinicalHistory: 100 } as const
export const exportLimit = (limit: number, format: 'pdf' | 'csv') => format === 'pdf' ? Math.min(limit, EXPORT_LIMITS.pdfRows) : limit
export function assertExportSize(rows: number, limit: number) {
  if (rows > limit) throw new AppError(422, 'REPORT_TOO_LARGE', 'The report has more rows than can be exported at once; narrow the filters', { rows, limit })
}

// Half-open ranges compose without counting midnight twice. Defaults include today: the last 7
// UTC days for the dashboard, the last 30 for reports.
export function resolveReportRange(query: { from?: string; to?: string; bucket?: ReportBucket }, dashboard: boolean, now = new Date()): ReportRange {
  const today = new Date(now); today.setUTCHours(0, 0, 0, 0)
  const from = query.from ? new Date(query.from) : new Date(today.getTime() - (dashboard ? DASHBOARD_DEFAULT_DAYS - 1 : 29) * DAY_MS)
  const to = query.to ? new Date(query.to) : new Date(today.getTime() + DAY_MS)
  if (!paired(query) || !Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime())
    || from >= to || from.getUTCFullYear() < 1 || to.getUTCFullYear() > 9999) {
    throw new AppError(400, 'INVALID_REPORT_RANGE', 'Report range must have ordered, supported endpoints')
  }
  if (to.getTime() - from.getTime() > MAX_RANGE_DAYS * DAY_MS) {
    throw new AppError(400, 'REPORT_RANGE_TOO_LARGE', 'Report range cannot exceed 366 days')
  }
  if (dashboard && to.getTime() - from.getTime() > DASHBOARD_MAX_DAYS * DAY_MS) {
    throw new AppError(400, 'REPORT_RANGE_TOO_LARGE', 'Dashboard range cannot exceed 31 days')
  }
  return { from, to, bucket: query.bucket ?? 'day' }
}
