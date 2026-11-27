import { z } from 'zod'
import type { AuditAction, AuditEntityType, Prisma } from '../../generated/prisma/client.js'

const metadataSchema = z.object({
  source: z.enum(['CLI', 'API', 'SYSTEM']),
  audience: z.enum(['ALL', 'ROLE']).optional(),
  recipientCount: z.number().int().min(1).max(10000).optional(),
  changedFields: z.array(z.enum(['role', 'status', 'demographics', 'schedule', 'clinicalRecord', 'readAt', 'medications'])).max(6).optional(),
  // Report exports (Phase 19I): which report, the format, how many rows, the period and the names of
  // the filters used. Never filter values (a search may be a patient's name) or report contents.
  report: z.enum(['MANAGEMENT', 'PATIENT_REGISTER', 'ADMISSIONS', 'CLINICAL', 'CLINICAL_ACTIVITY']).optional(),
  scope: z.enum(['RECORD', 'ADMISSION', 'HISTORY']).optional(),
  format: z.enum(['PDF', 'CSV']).optional(),
  rows: z.number().int().min(0).max(1000000).optional(),
  periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  filters: z.array(z.enum(['sex', 'status', 'search', 'room', 'basis', 'clinician'])).max(6).optional(),
}).strict().refine((value) => (value.audience === undefined) === (value.recipientCount === undefined))

export interface AuditInput {
  actorId?: string
  action: AuditAction
  entityType: AuditEntityType
  entityId: string
  requestId?: string
  ipAddress?: string
  userAgent?: string
  metadata: z.input<typeof metadataSchema>
}

// Use inside the same transaction as the change being recorded.
export function appendAuditEvent(transaction: Prisma.TransactionClient, input: AuditInput) {
  const metadata = metadataSchema.safeParse(input.metadata)
  if (!metadata.success) throw new Error('Invalid audit metadata')
  return transaction.auditEvent.create({ data: { ...input, metadata: metadata.data } })
}
