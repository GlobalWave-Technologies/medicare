import { Router } from 'express'
import { z } from 'zod'
import type { PrismaClient } from '../../generated/prisma/client.js'
import { requireAuth, requireCsrf } from '../../middleware/authentication.js'
import { requirePermission } from '../../middleware/authorization.js'
import { authContext, auditContext } from '../auth/auth.context.js'
import { toComplaint, toComplaintOption } from './complaint.dto.js'
import { complaintIdSchema, complaintQuerySchema, createComplaintSchema } from './complaint.validation.js'
import { createComplaint, deactivateComplaint, listComplaintOptions, listComplaints, reactivateComplaint } from './complaint.service.js'

const commandSchema = z.object({}).strict()

// The complaint catalog. Reading it lists names only; complaints on clinical records live with the
// records. Admin and Medical Officers add complaints (Medical Officers while documenting); only
// Admin deactivates or reactivates them. The Records Officer has no access.
export function complaintRoutes(db: PrismaClient, origin: string) {
  const router = Router()
  router.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next() })
  router.use(requireAuth(db), requireCsrf(origin))
  router.get('/', requirePermission('COMPLAINT_CATALOG_READ'), async (req, res) => {
    const result = await listComplaints(db, complaintQuerySchema.parse(req.query))
    res.json({ success: true, data: { items: result.items.map(toComplaint), pagination: result.pagination } })
  })
  // Every active complaint, for the clinical-record picker.
  router.get('/options', requirePermission('COMPLAINT_CATALOG_READ'), async (_req, res) => {
    res.json({ success: true, data: { items: (await listComplaintOptions(db)).map(toComplaintOption) } })
  })
  router.post('/', requirePermission('COMPLAINT_CATALOG_ADD'), async (req, res) => {
    const value = await createComplaint(db, authContext(req), auditContext(req), createComplaintSchema.parse(req.body))
    res.status(201).json({ success: true, data: { complaint: toComplaint(value) } })
  })
  for (const [path, command] of [['deactivate', deactivateComplaint], ['reactivate', reactivateComplaint]] as const) {
    router.post(`/:id/${path}`, requirePermission('COMPLAINT_CATALOG_MANAGE'), async (req, res) => {
      commandSchema.parse(req.body ?? {})
      const value = await command(db, authContext(req), auditContext(req), complaintIdSchema.parse(req.params).id)
      res.json({ success: true, data: { complaint: toComplaint(value) } })
    })
  }
  return router
}
