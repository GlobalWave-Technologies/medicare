import { randomUUID } from 'node:crypto'
import { Prisma, type AuditAction, type AuditEntityType, type PrismaClient, type StaffRole } from '../../generated/prisma/client.js'
import { assertCurrentActor } from '../auth/security.transaction.js'
import type { AuditContext, AuthContext } from '../auth/auth.context.js'
import { appendAuditEvent, type AuditInput } from '../../shared/audit/audit.js'
import { assertPermission, hasPermission, type Permission } from '../../shared/authorization/permissions.js'
import { AppError } from '../../shared/errors/AppError.js'
import { rangeDto } from './report.dto.js'
import { managementReport } from './report.management.js'
import { renderManagementPdf } from './report.pdf.js'
import { renderManagementCsv } from './report.csv.js'
import { admissionRegister, filterNames, patientRegister } from './report.registers.js'
import { clinicalActivity, clinicalAdmissionReport, clinicalHistoryReport, clinicalRecordReport } from './report.clinical.js'
import { renderAdmissionRegisterCsv, renderAdmissionRegisterPdf, renderClinicalActivityCsv, renderClinicalPdf, renderPatientRegisterCsv,
  renderPatientRegisterPdf } from './report.render.js'
import { filePeriod, periodDates, reportFileName } from './report.format.js'
import { EXPORT_LIMITS, assertExportSize, exportLimit, resolveReportRange, type AdmissionRegisterFilters, type ClinicalActivityFilters, type PatientRegisterFilters,
  type ReportQuery } from './report.validation.js'

// Every report is read in one transaction that re-checks the staff member's current role and status
// (a role changed mid-session takes effect at once). Timestamps are bound in UTC.
function read<T>(db: PrismaClient, auth: AuthContext, permission: Permission, operation: (tx: Prisma.TransactionClient, role: StaffRole) => Promise<T>) {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`
    await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(1296385106, 1)`
    const role = await assertCurrentActor(tx, auth)
    assertPermission(role, permission)
    return operation(tx, role)
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 15000 })
}

export type ExportFile = { body: Buffer; fileName: string; contentType: string }
type Format = 'pdf' | 'csv'
const contentType = (format: Format) => format === 'pdf' ? 'application/pdf' : 'text/csv; charset=utf-8'
const FORMAT = { pdf: 'PDF', csv: 'CSV' } as const
type ExportAudit = { action: AuditAction; entityType: AuditEntityType; entityId: string; metadata: AuditInput['metadata'] }
// The export is recorded only after the file was generated: the record says a file was produced for
// this person, not that it was downloaded or opened. Nothing about its contents is stored.
async function recorded(db: PrismaClient, auth: AuthContext, context: AuditContext, file: ExportFile, audit: ExportAudit) {
  await db.$transaction((tx) => appendAuditEvent(tx, { ...context, actorId: auth.principal.id, ...audit }))
  return file
}
const reportId = () => randomUUID()
const period = (range: { from: Date; to: Date }) => { const { first, last } = periodDates(range); return { periodStart: first, periodEnd: last } }

// A refused export by a signed-in staff member is recorded (who, which report, which format), then
// refused. The role is the one on the current session; the transaction re-check covers later changes.
export type ExportKind = 'MANAGEMENT' | 'PATIENT_REGISTER' | 'ADMISSIONS' | 'CLINICAL' | 'CLINICAL_ACTIVITY'
export async function guardExport(db: PrismaClient, auth: AuthContext, context: AuditContext, permission: Permission, report: ExportKind, format: Format) {
  if (hasPermission(auth.principal.role, permission)) return
  await db.$transaction((tx) => appendAuditEvent(tx, { ...context, actorId: auth.principal.id, action: 'REPORT_EXPORT_DENIED', entityType: 'REPORT',
    entityId: reportId(), metadata: { source: 'API', report, format: FORMAT[format] } }))
  throw new AppError(403, 'FORBIDDEN', 'Permission denied')
}

// ---- On-screen reports ---------------------------------------------------------------------------------
const pageOf = (page: number, limit: number) => ({ skip: (page - 1) * limit, take: limit })
export function getPatientRegister(db: PrismaClient, auth: AuthContext, query: PatientRegisterFilters & { page: number; limit: number }) {
  return read(db, auth, 'REPORT_OPERATIONAL_VIEW', async (tx) => {
    const now = new Date(), range = resolveReportRange(query, false, now), { page, limit, ...filters } = query
    const result = await patientRegister(tx, range, filters, pageOf(page, limit), now)
    return { generatedAt: now.toISOString(), range: rangeDto(range), exportLimits: { csv: EXPORT_LIMITS.patientRegister, pdf: EXPORT_LIMITS.pdfRows }, ...result,
      pagination: { page, limit, total: result.total, totalPages: Math.ceil(result.total / limit) } }
  })
}
export function getAdmissionRegister(db: PrismaClient, auth: AuthContext, query: AdmissionRegisterFilters & { page: number; limit: number }) {
  return read(db, auth, 'REPORT_OPERATIONAL_VIEW', async (tx) => {
    const now = new Date(), range = resolveReportRange(query, false, now), { page, limit, ...filters } = query
    const result = await admissionRegister(tx, range, filters, pageOf(page, limit), now)
    return { generatedAt: now.toISOString(), range: rangeDto(range), exportLimits: { csv: EXPORT_LIMITS.admissions, pdf: EXPORT_LIMITS.pdfRows }, ...result,
      pagination: { page, limit, total: result.total, totalPages: Math.ceil(result.total / limit) } }
  })
}
export function getClinicalActivity(db: PrismaClient, auth: AuthContext, query: ClinicalActivityFilters & { page: number; limit: number }) {
  return read(db, auth, 'REPORT_CLINICAL_EXPORT', async (tx) => {
    const now = new Date(), range = resolveReportRange(query, false, now), { page, limit, ...filters } = query
    const result = await clinicalActivity(tx, range, filters, auth.principal.id, pageOf(page, limit))
    return { generatedAt: now.toISOString(), range: rangeDto(range), exportLimits: { csv: EXPORT_LIMITS.clinicalActivity }, ...result,
      pagination: { page, limit, total: result.total, totalPages: Math.ceil(result.total / limit) } }
  })
}

// ---- Downloads -------------------------------------------------------------------------------------------
export async function exportManagement(db: PrismaClient, auth: AuthContext, context: AuditContext, query: ReportQuery & { format: Format }) {
  const { format, ...rest } = query
  const report = await read(db, auth, 'REPORT_OPERATIONAL_VIEW', (tx) => { const now = new Date(); return managementReport(tx, resolveReportRange(rest, false, now), now) })
  const range = { from: new Date(report.range.from), to: new Date(report.range.to) }
  const file = { body: format === 'pdf' ? renderManagementPdf(report) : renderManagementCsv(report), fileName: reportFileName('management-report', range, format), contentType: contentType(format) }
  return recorded(db, auth, context, file, { action: 'MANAGEMENT_REPORT_EXPORTED', entityType: 'REPORT', entityId: reportId(),
    metadata: { source: 'API', format: FORMAT[format], ...period(range) } })
}
export async function exportPatientRegister(db: PrismaClient, auth: AuthContext, context: AuditContext, query: PatientRegisterFilters & { format: Format }) {
  const { format, ...filters } = query
  const { rows, range, now } = await read(db, auth, 'REPORT_OPERATIONAL_VIEW', async (tx) => {
    const now = new Date(), range = resolveReportRange(filters, false, now)
    const limit = exportLimit(EXPORT_LIMITS.patientRegister, format)
    const result = await patientRegister(tx, range, filters, { skip: 0, take: limit + 1 }, now)
    assertExportSize(result.total, limit)
    return { rows: result.rows, range, now }
  })
  const body = format === 'pdf' ? renderPatientRegisterPdf(rows, range, filters, now) : renderPatientRegisterCsv(rows, range, filters, now)
  return recorded(db, auth, context, { body, fileName: reportFileName('patient-register', range, format), contentType: contentType(format) },
    { action: 'PATIENT_REGISTER_EXPORTED', entityType: 'REPORT', entityId: reportId(),
      metadata: { source: 'API', format: FORMAT[format], rows: rows.length, ...period(range), filters: filterNames(filters, ['sex', 'status', 'search']) as ('sex' | 'status' | 'search')[] } })
}
export async function exportAdmissionRegister(db: PrismaClient, auth: AuthContext, context: AuditContext, query: AdmissionRegisterFilters & { format: Format }) {
  const { format, ...filters } = query
  const { report, range, now } = await read(db, auth, 'REPORT_OPERATIONAL_VIEW', async (tx) => {
    const now = new Date(), range = resolveReportRange(filters, false, now)
    const limit = exportLimit(EXPORT_LIMITS.admissions, format)
    const report = await admissionRegister(tx, range, filters, { skip: 0, take: limit + 1 }, now)
    assertExportSize(report.total, limit)
    return { report, range, now }
  })
  const body = format === 'pdf' ? renderAdmissionRegisterPdf(report, range, filters, now) : renderAdmissionRegisterCsv(report, range, filters, now)
  const used = filterNames(filters, ['status', 'sex', 'room', 'search']) as ('status' | 'sex' | 'room' | 'search')[]
  return recorded(db, auth, context, { body, fileName: reportFileName('admissions', range, format), contentType: contentType(format) },
    { action: 'ADMISSIONS_REPORT_EXPORTED', entityType: 'REPORT', entityId: reportId(),
      metadata: { source: 'API', format: FORMAT[format], rows: report.rows.length, ...period(range), filters: filters.basis === 'admitted' ? used : ['basis', ...used] } })
}
export async function exportClinicalActivity(db: PrismaClient, auth: AuthContext, context: AuditContext, query: ClinicalActivityFilters & { format: 'csv' }) {
  const { format, ...filters } = query
  const { rows, range, now } = await read(db, auth, 'REPORT_CLINICAL_EXPORT', async (tx) => {
    const now = new Date(), range = resolveReportRange(filters, false, now)
    const result = await clinicalActivity(tx, range, filters, auth.principal.id, { skip: 0, take: EXPORT_LIMITS.clinicalActivity + 1 })
    assertExportSize(result.total, EXPORT_LIMITS.clinicalActivity)
    return { rows: result.rows, range, now }
  })
  const body = renderClinicalActivityCsv(rows, range, filters.clinician, filters.search, now)
  const used = [...(filters.clinician === 'mine' ? ['clinician' as const] : []), ...(filters.search ? ['search' as const] : [])]
  return recorded(db, auth, context, { body, fileName: reportFileName('clinical-activity', range, format), contentType: contentType(format) },
    { action: 'CLINICAL_ACTIVITY_EXPORTED', entityType: 'REPORT', entityId: reportId(),
      metadata: { source: 'API', format: 'CSV', rows: rows.length, ...period(range), filters: used } })
}
// Individual clinical reports name no patient and no diagnosis in the file name: only the record or
// admission reference, or the period.
export async function exportClinicalRecord(db: PrismaClient, auth: AuthContext, context: AuditContext, id: string) {
  const { report, now } = await read(db, auth, 'REPORT_CLINICAL_EXPORT', async (tx) => { const now = new Date(); return { report: await clinicalRecordReport(tx, id, now), now } })
  return recorded(db, auth, context, { body: renderClinicalPdf(report, now), fileName: `osagyefocare-clinical-record-${report.reference}.pdf`, contentType: contentType('pdf') },
    { action: 'CLINICAL_REPORT_EXPORTED', entityType: 'ENCOUNTER', entityId: id, metadata: { source: 'API', format: 'PDF', scope: 'RECORD', rows: 1 } })
}
export async function exportClinicalAdmission(db: PrismaClient, auth: AuthContext, context: AuditContext, id: string) {
  const { report, now } = await read(db, auth, 'REPORT_CLINICAL_EXPORT', async (tx) => { const now = new Date(); return { report: await clinicalAdmissionReport(tx, id, now), now } })
  const rows = report.groups.reduce((total, group) => total + group.records.length, 0)
  return recorded(db, auth, context, { body: renderClinicalPdf(report, now), fileName: `osagyefocare-clinical-admission-${report.reference}.pdf`, contentType: contentType('pdf') },
    { action: 'CLINICAL_REPORT_EXPORTED', entityType: 'ADMISSION', entityId: id, metadata: { source: 'API', format: 'PDF', scope: 'ADMISSION', rows } })
}
export async function exportClinicalHistory(db: PrismaClient, auth: AuthContext, context: AuditContext, patientId: string, query: { from: string; to: string }) {
  const { report, range, now } = await read(db, auth, 'REPORT_CLINICAL_EXPORT', async (tx) => {
    const now = new Date(), range = resolveReportRange(query, false, now)
    return { report: await clinicalHistoryReport(tx, patientId, range, now), range, now }
  })
  const rows = report.groups.reduce((total, group) => total + group.records.length, 0)
  return recorded(db, auth, context, { body: renderClinicalPdf(report, now, range), fileName: `osagyefocare-clinical-history-${filePeriod(range)}.pdf`, contentType: contentType('pdf') },
    { action: 'CLINICAL_REPORT_EXPORTED', entityType: 'PATIENT', entityId: patientId, metadata: { source: 'API', format: 'PDF', scope: 'HISTORY', rows, ...period(range) } })
}
