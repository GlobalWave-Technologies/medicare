import { Router, type Request, type Response } from 'express'
import type { PrismaClient } from '../../generated/prisma/client.js'
import { requireAuth } from '../../middleware/authentication.js'
import { requirePermission } from '../../middleware/authorization.js'
import type { Permission } from '../../shared/authorization/permissions.js'
import { auditContext, authContext } from '../auth/auth.context.js'
import { admissionRegisterExportSchema, admissionRegisterQuerySchema, clinicalActivityExportSchema, clinicalActivityQuerySchema, clinicalHistorySchema,
  clinicalPdfSchema, dashboardQuerySchema, managementExportSchema, patientRegisterExportSchema, patientRegisterQuerySchema, reportIdSchema,
  reportQuerySchema } from './report.validation.js'
import { getDashboardForPrincipal, getPatientReport, getAdmissionReport, getManagementReport } from './report.service.js'
import { exportAdmissionRegister, exportClinicalActivity, exportClinicalAdmission, exportClinicalHistory, exportClinicalRecord, exportManagement,
  exportPatientRegister, getAdmissionRegister, getClinicalActivity, getPatientRegister, guardExport, type ExportFile, type ExportKind } from './report.exports.js'

// Reports and their files are personal data: never cached by the browser, a proxy or the service
// worker, never stored on the server, and only ever produced for a signed-in staff member.
function authenticatedRouter(db: PrismaClient) {
  const router = Router()
  router.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); res.setHeader('Pragma', 'no-cache'); next() })
  router.use(requireAuth(db))
  return router
}
export function dashboardRoutes(db: PrismaClient) {
  const router = authenticatedRouter(db)
  router.get('/', async (req, res) => {
    res.json({ success: true, data: await getDashboardForPrincipal(db, authContext(req), dashboardQuerySchema.parse(req.query)) })
  })
  return router
}
function send(res: Response, file: ExportFile) {
  res.setHeader('Content-Type', file.contentType)
  res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`)
  res.setHeader('Content-Length', String(file.body.length))
  res.send(file.body)
}
// The requested format, read leniently only so a refused attempt can be recorded before validation.
const requestedFormat = (req: Request) => req.query.format === 'csv' ? 'csv' as const : 'pdf' as const
const guard = (db: PrismaClient, req: Request, permission: Permission, report: ExportKind) =>
  guardExport(db, authContext(req), auditContext(req), permission, report, requestedFormat(req))

export function reportRoutes(db: PrismaClient) {
  const router = authenticatedRouter(db)
  // Operational reports: Administrator and Records Officer.
  router.get('/patients', requirePermission('REPORT_OPERATIONAL_VIEW'), async (req, res) => {
    res.json({ success: true, data: await getPatientReport(db, authContext(req), reportQuerySchema.parse(req.query)) })
  })
  router.get('/admissions', requirePermission('REPORT_OPERATIONAL_VIEW'), async (req, res) => {
    res.json({ success: true, data: await getAdmissionReport(db, authContext(req), reportQuerySchema.parse(req.query)) })
  })
  router.get('/management', requirePermission('REPORT_OPERATIONAL_VIEW'), async (req, res) => {
    res.json({ success: true, data: await getManagementReport(db, authContext(req), reportQuerySchema.parse(req.query)) })
  })
  router.get('/management/export', async (req, res) => {
    await guard(db, req, 'REPORT_OPERATIONAL_VIEW', 'MANAGEMENT')
    send(res, await exportManagement(db, authContext(req), auditContext(req), managementExportSchema.parse(req.query)))
  })
  router.get('/patient-register', requirePermission('REPORT_OPERATIONAL_VIEW'), async (req, res) => {
    res.json({ success: true, data: await getPatientRegister(db, authContext(req), patientRegisterQuerySchema.parse(req.query)) })
  })
  router.get('/patient-register/export', async (req, res) => {
    await guard(db, req, 'REPORT_OPERATIONAL_VIEW', 'PATIENT_REGISTER')
    send(res, await exportPatientRegister(db, authContext(req), auditContext(req), patientRegisterExportSchema.parse(req.query)))
  })
  router.get('/admission-register', requirePermission('REPORT_OPERATIONAL_VIEW'), async (req, res) => {
    res.json({ success: true, data: await getAdmissionRegister(db, authContext(req), admissionRegisterQuerySchema.parse(req.query)) })
  })
  router.get('/admission-register/export', async (req, res) => {
    await guard(db, req, 'REPORT_OPERATIONAL_VIEW', 'ADMISSIONS')
    send(res, await exportAdmissionRegister(db, authContext(req), auditContext(req), admissionRegisterExportSchema.parse(req.query)))
  })
  // Clinical reports: Medical Officers only, from the finalized records they can already read.
  router.get('/clinical/activity', requirePermission('REPORT_CLINICAL_EXPORT'), async (req, res) => {
    res.json({ success: true, data: await getClinicalActivity(db, authContext(req), clinicalActivityQuerySchema.parse(req.query)) })
  })
  router.get('/clinical/activity/export', async (req, res) => {
    await guard(db, req, 'REPORT_CLINICAL_EXPORT', 'CLINICAL_ACTIVITY')
    send(res, await exportClinicalActivity(db, authContext(req), auditContext(req), clinicalActivityExportSchema.parse(req.query)))
  })
  router.get('/clinical/records/:id/export', async (req, res) => {
    await guard(db, req, 'REPORT_CLINICAL_EXPORT', 'CLINICAL')
    clinicalPdfSchema.parse(req.query)
    send(res, await exportClinicalRecord(db, authContext(req), auditContext(req), reportIdSchema.parse(req.params.id)))
  })
  router.get('/clinical/admissions/:id/export', async (req, res) => {
    await guard(db, req, 'REPORT_CLINICAL_EXPORT', 'CLINICAL')
    clinicalPdfSchema.parse(req.query)
    send(res, await exportClinicalAdmission(db, authContext(req), auditContext(req), reportIdSchema.parse(req.params.id)))
  })
  router.get('/clinical/patients/:id/export', async (req, res) => {
    await guard(db, req, 'REPORT_CLINICAL_EXPORT', 'CLINICAL')
    const { from, to } = clinicalHistorySchema.parse(req.query)
    send(res, await exportClinicalHistory(db, authContext(req), auditContext(req), reportIdSchema.parse(req.params.id), { from, to }))
  })
  return router
}
