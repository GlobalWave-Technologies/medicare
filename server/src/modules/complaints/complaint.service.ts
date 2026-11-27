import { Prisma, type PrismaClient } from '../../generated/prisma/client.js'
import type { AuditContext, AuthContext } from '../auth/auth.context.js'
import { assertCurrentActor } from '../auth/security.transaction.js'
import { assertPermission, type Permission } from '../../shared/authorization/permissions.js'
import { appendAuditEvent } from '../../shared/audit/audit.js'
import { AppError } from '../../shared/errors/AppError.js'
import type { ComplaintRow } from './complaint.dto.js'
import type { ComplaintQuery, CreateComplaintInput } from './complaint.validation.js'

// The clinical-record picker loads every active complaint at once; the catalog is a short list.
export const OPTION_LIMIT = 1000
const select = { id: true, name: true, active: true, createdAt: true, updatedAt: true } as const
const notFound = () => new AppError(404, 'COMPLAINT_NOT_FOUND', 'Complaint not found')
const alreadyExists = () => new AppError(409, 'COMPLAINT_ALREADY_EXISTS', 'A complaint with this name is already in the catalog')
// Adding never reactivates: only Admin can bring an inactive complaint back.
const existsInactive = () => new AppError(409, 'COMPLAINT_EXISTS_INACTIVE', 'A complaint with this name is already in the catalog but is inactive')
const escapeLike = (value: string) => value.replace(/[\\%_]/g, '\\$&')

function catalogTransaction<T>(db: PrismaClient, auth: AuthContext, permission: Permission, operation: (tx: Prisma.TransactionClient) => Promise<T>) {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(1296385106, 1)`
    assertPermission(await assertCurrentActor(tx, auth), permission)
    return operation(tx)
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 10000 })
}

// Sorted ignoring case, as in the medication catalog.
export async function listComplaints(db: PrismaClient, query: ComplaintQuery) {
  const conditions: Prisma.Sql[] = []
  if (query.status !== 'all') conditions.push(Prisma.sql`"active" = ${query.status === 'active'}`)
  if (query.search) conditions.push(Prisma.sql`"name" ILIKE ${`%${escapeLike(query.search)}%`}`)
  const where = conditions.length ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}` : Prisma.empty
  const items = await db.$queryRaw<ComplaintRow[]>`SELECT "id", "name", "active", "createdAt", "updatedAt" FROM "Complaint" ${where}
    ORDER BY lower("name"), "id" LIMIT ${query.limit}::int OFFSET ${(query.page - 1) * query.limit}::int`
  const [{ total }] = await db.$queryRaw<[{ total: bigint }]>`SELECT count(*) AS total FROM "Complaint" ${where}`
  const count = Number(total)
  return { items, pagination: { page: query.page, limit: query.limit, total: count, totalPages: Math.ceil(count / query.limit) } }
}

export function listComplaintOptions(db: PrismaClient) {
  return db.$queryRaw<Array<Pick<ComplaintRow, 'id' | 'name'>>>`SELECT "id", "name" FROM "Complaint" WHERE "active"
    ORDER BY lower("name"), "id" LIMIT ${OPTION_LIMIT}::int`
}

export async function createComplaint(db: PrismaClient, auth: AuthContext, context: AuditContext, input: CreateComplaintInput) {
  try {
    return await catalogTransaction(db, auth, 'COMPLAINT_CATALOG_ADD', async (tx) => {
      // A clear refusal first; the case-insensitive unique index is the final guard for concurrent adds.
      const [existing] = await tx.$queryRaw<Array<{ id: string; active: boolean }>>`SELECT "id", "active" FROM "Complaint" WHERE lower("name") = lower(${input.name})`
      if (existing) throw existing.active ? alreadyExists() : existsInactive()
      const value = await tx.complaint.create({ data: { name: input.name }, select })
      // The entry only: no name, patient or record ever goes into the audit metadata.
      await appendAuditEvent(tx, { ...context, actorId: auth.principal.id, action: 'COMPLAINT_CREATED', entityType: 'COMPLAINT',
        entityId: value.id, metadata: { source: 'API' } })
      return value
    })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw alreadyExists()
    throw error
  }
}

// Repeating the current state changes nothing and records no second event. Deactivation only hides
// the complaint from new clinical records: every record that names it stays as written.
function setActive(db: PrismaClient, auth: AuthContext, context: AuditContext, id: string, active: boolean) {
  return catalogTransaction(db, auth, 'COMPLAINT_CATALOG_MANAGE', async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Complaint" WHERE "id" = ${id}::uuid FOR UPDATE`
    const current = await tx.complaint.findUnique({ where: { id }, select })
    if (!current) throw notFound()
    if (current.active === active) return current
    const value = await tx.complaint.update({ where: { id }, data: { active }, select })
    await appendAuditEvent(tx, { ...context, actorId: auth.principal.id, action: active ? 'COMPLAINT_REACTIVATED' : 'COMPLAINT_DEACTIVATED',
      entityType: 'COMPLAINT', entityId: id, metadata: { source: 'API' } })
    return value
  })
}
export const deactivateComplaint = (db: PrismaClient, auth: AuthContext, context: AuditContext, id: string) => setActive(db, auth, context, id, false)
export const reactivateComplaint = (db: PrismaClient, auth: AuthContext, context: AuditContext, id: string) => setActive(db, auth, context, id, true)
