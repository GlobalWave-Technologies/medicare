import { randomUUID } from 'node:crypto'
import { Writable } from 'node:stream'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../src/app.js'
import { disconnectDatabase } from '../src/database/prisma.js'
import { createLogger } from '../src/shared/logger/logger.js'
import { hashPassword } from '../src/shared/security/password.js'
import { createSession } from '../src/modules/auth/session.service.js'
import { isolatedTestEnvironment, testDatabase } from './helpers/database.js'
import type { StaffRole } from '../src/generated/prisma/client.js'

// Phase 19H: the complaint catalog. Medical Officers choose presenting complaints from it and may add
// a missing one while documenting; only administrators deactivate and reactivate; the Records Officer
// has no access. Complaints on finalized records stay permanent.
const db = testDatabase(), env = isolatedTestEnvironment(), base = '/api/v1/complaints'
type Actor = { id: string; cookie: string; csrf: string }
const actors = new Map<StaffRole, Actor>()
const actor = (role: StaffRole = 'DOCTOR_IN_CHARGE') => actors.get(role)!
let hash: string, logs = '', app: ReturnType<typeof createApp>
// The client's list, with "Lightheadedness" for the supplied "Lightheadness".
const seeded = ['Abdominal Pain', 'Allergic Reaction', 'Asthmatic Attack', 'Boils/Rashes/Itches', 'Burns', 'Chest Pains', 'Chills', 'Cold/Running Nose', 'Coughs',
  'Diarrhoea', 'Earache', 'Fever', 'General Body Pain', 'Headache', 'Heartburns', 'Lightheadedness', 'Menstrual Pain', 'Neck Pain', 'Sore Throat', 'Stomach Ache', 'Ulcer', 'Wounds']
const byName = (names: string[]) => [...names].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))

async function newActor(role: StaffRole, mustChangePassword = false): Promise<Actor> {
  const user = await db.staffUser.create({ data: { firstName: 'Synthetic', lastName: 'Complaints', email: `${randomUUID()}@example.test`,
    role, status: 'ACTIVE', passwordHash: hash, passwordChangedAt: new Date(), mustChangePassword } })
  const session = await db.$transaction((tx) => createSession(tx, user.id))
  return { id: user.id, cookie: `medicare_session=${session.token}`, csrf: session.session.csrfToken }
}
function send(method: 'post' | 'patch' | 'delete', path: string, body: object = {}, who = actor()) {
  return request(app)[method](path).set('Cookie', who.cookie).set('Origin', env.CLIENT_ORIGIN).set('X-CSRF-Token', who.csrf).send(body)
}
const read = (path: string, who = actor()) => request(app).get(path).set('Cookie', who.cookie)
const create = (name: string, who = actor('ADMIN')) => send('post', base, { name }, who)
const complaintId = async (name: string) => (await db.complaint.findFirstOrThrow({ where: { name } })).id
async function newComplaint(prefix = 'Synthetic complaint', who = actor('ADMIN')) {
  const response = await create(`${prefix} ${randomUUID().slice(0, 8)}`, who)
  expect(response.status).toBe(201)
  return response.body.data.complaint as { id: string; name: string; active: boolean }
}
async function admitted() {
  const patient = await db.patient.create({ data: { firstName: 'Synthetic', lastName: `Complaint-${randomUUID()}`, sex: 'FEMALE', createdById: actor('ADMIN').id } })
  const at = new Date(Date.now() - 3 * 3600000)
  return db.admission.create({ data: { patientId: patient.id, roomNumber: 'Ward C - Bed 2', admittedAt: at, admittedById: actor('ADMIN').id,
    rooms: { create: { roomNumber: 'Ward C - Bed 2', assignedAt: at, assignedById: actor('ADMIN').id } } } })
}
type Recorded = { id: string; complaintId: string | null; description: string }
async function record(complaintIds: string[], extra: object = {}) {
  const admission = await admitted()
  const response = await send('post', '/api/v1/encounters', { admissionId: admission.id, occurredAt: new Date(Date.now() - 60000).toISOString(),
    complaints: complaintIds.map((id) => ({ complaintId: id })), ...extra })
  expect(response.status).toBe(201)
  return response.body.data.encounter as { id: string; status: string; complaints: Recorded[] }
}

beforeAll(async () => {
  hash = await hashPassword('Synthetic complaint test passphrase')
  for (const role of ['ADMIN', 'RECORDS_OFFICER', 'DOCTOR_IN_CHARGE'] as const) actors.set(role, await newActor(role))
})
beforeEach(() => {
  logs = ''
  app = createApp({ env, prisma: db, checkDatabase: async () => {}, logger: createLogger('info', new Writable({
    write(chunk: Buffer, _encoding, callback) { logs += chunk.toString(); callback() },
  })) })
})
afterAll(disconnectDatabase)

describe('initial catalog', () => {
  it('seeds the client\'s twenty-two complaints, active, sorted ignoring case, with Lightheadedness spelled out', async () => {
    const options = await read(`${base}/options`)
    expect(options.status).toBe(200)
    expect(options.headers['cache-control']).toBe('no-store')
    expect(options.body.data.items.map((item: { name: string }) => item.name)).toEqual(byName(seeded))
    expect(options.body.data.items.every((item: object) => Object.keys(item).sort().join() === 'id,name')).toBe(true)
    expect(await db.complaint.count({ where: { active: true } })).toBe(22)
    expect(await db.complaint.count({ where: { name: { equals: 'Lightheadness', mode: 'insensitive' } } })).toBe(0)
  })
  it('re-running the seed adds nothing', async () => {
    const values = seeded.map((name) => `('${name}')`).join(', ')
    expect(await db.$executeRawUnsafe(`INSERT INTO "Complaint" ("name") VALUES ${values} ON CONFLICT ((lower("name"))) DO NOTHING`)).toBe(0)
    expect(await db.complaint.count({ where: { name: { in: seeded } } })).toBe(22)
  })
})

describe('catalog authorization', () => {
  const id = randomUUID()
  const routes = [['get', base], ['get', `${base}/options`], ['post', base], ['post', `${base}/${id}/deactivate`], ['post', `${base}/${id}/reactivate`]] as const
  it.each(routes)('rejects anonymous %s %s', async (method, path) => expect((await request(app)[method](path)).status).toBe(401))
  it('lets Admin and Medical Officers read the catalog; the Records Officer has no access', async () => {
    for (const role of ['ADMIN', 'DOCTOR_IN_CHARGE'] as const) {
      expect((await read(base, actor(role))).status).toBe(200)
      expect((await read(`${base}/options`, actor(role))).status).toBe(200)
    }
    for (const path of [base, `${base}/options`, `${base}?status=all`]) expect((await read(path, actor('RECORDS_OFFICER'))).body.error.code).toBe('FORBIDDEN')
  })
  it('refuses every catalog change by the Records Officer', async () => {
    const complaint = await newComplaint()
    const before = await db.complaint.count(), audits = await db.auditEvent.count()
    const refused = await create(`Refused complaint ${randomUUID()}`, actor('RECORDS_OFFICER'))
    expect([refused.status, refused.body.error.code]).toEqual([403, 'FORBIDDEN'])
    for (const command of ['deactivate', 'reactivate']) expect((await send('post', `${base}/${complaint.id}/${command}`, {}, actor('RECORDS_OFFICER'))).status).toBe(403)
    expect(await db.complaint.count()).toBe(before)
    expect(await db.auditEvent.count()).toBe(audits)
  })
  it('lets a Medical Officer add a complaint but never deactivate or reactivate one', async () => {
    const doctor = actor(), active = await newComplaint('Kept active'), inactive = await newComplaint('Kept inactive')
    await send('post', `${base}/${inactive.id}/deactivate`, {}, actor('ADMIN'))
    const audits = await db.auditEvent.count()
    for (const [complaint, command] of [[active, 'deactivate'], [active, 'reactivate'], [inactive, 'reactivate'], [inactive, 'deactivate']] as const) {
      const response = await send('post', `${base}/${complaint.id}/${command}`, {}, doctor)
      expect([response.status, response.body.error.code]).toEqual([403, 'FORBIDDEN'])
    }
    expect((await db.complaint.findUniqueOrThrow({ where: { id: active.id } })).active).toBe(true)
    expect((await db.complaint.findUniqueOrThrow({ where: { id: inactive.id } })).active).toBe(false)
    expect(await db.auditEvent.count()).toBe(audits)
  })
  it('keeps a temporary-password account out of the catalog until the password is changed', async () => {
    const temporary = await newActor('DOCTOR_IN_CHARGE', true), name = `Temporary complaint ${randomUUID().slice(0, 8)}`
    const response = await create(name, temporary)
    expect([response.status, response.body.error.code]).toEqual([403, 'PASSWORD_CHANGE_REQUIRED'])
    expect((await read(`${base}/options`, temporary)).body.error.code).toBe('PASSWORD_CHANGE_REQUIRED')
    expect(await db.complaint.count({ where: { name } })).toBe(0)
  })
  it('requires CSRF and the trusted origin for catalog changes', async () => {
    const doctor = actor(), name = `CSRF complaint ${randomUUID()}`
    const missing = await request(app).post(base).set('Cookie', doctor.cookie).set('Origin', env.CLIENT_ORIGIN).send({ name })
    expect([missing.status, missing.body.error.code]).toEqual([403, 'CSRF_INVALID'])
    const foreign = await request(app).post(base).set('Cookie', doctor.cookie).set('Origin', 'https://attacker.example').set('X-CSRF-Token', doctor.csrf).send({ name })
    expect(foreign.status).toBe(403)
    expect(await db.complaint.count({ where: { name } })).toBe(0)
  })
  it('re-checks the role on every request: a Medical Officer moved to Records Officer is refused', async () => {
    const moved = await newActor('DOCTOR_IN_CHARGE'), name = `Moved officer complaint ${randomUUID().slice(0, 8)}`
    await db.staffUser.update({ where: { id: moved.id }, data: { role: 'RECORDS_OFFICER' } })
    expect((await create(name, moved)).status).toBe(403)
    expect(await db.complaint.count({ where: { name } })).toBe(0)
  })
})

describe('adding complaints', () => {
  it.each(['ADMIN', 'DOCTOR_IN_CHARGE'] as const)('lets %s add a complaint with a tidy name, audited by entry only', async (role) => {
    const who = actor(role), tag = randomUUID().slice(0, 8)
    const response = await send('post', base, { name: `  Joint   Pain ${tag} ` }, who)
    expect(response.status).toBe(201)
    const value = response.body.data.complaint
    expect(Object.keys(value).sort()).toEqual(['id', 'name', 'active', 'createdAt', 'updatedAt'].sort())
    expect(value).toMatchObject({ name: `Joint Pain ${tag}`, active: true })
    const events = await db.auditEvent.findMany({ where: { requestId: response.headers['x-request-id'] } })
    expect(events.map((event) => [event.action, event.entityType, event.entityId, event.actorId, event.metadata]))
      .toEqual([['COMPLAINT_CREATED', 'COMPLAINT', value.id, who.id, { source: 'API' }]])
    expect((await read(`${base}/options`)).body.data.items).toContainEqual({ id: value.id, name: value.name })
  })
  it('lets a Medical Officer record a complaint they just added, straight away', async () => {
    const added = await newComplaint('Just added', actor())
    const encounter = await record([added.id])
    expect(encounter.complaints.map((item) => [item.complaintId, item.description])).toEqual([[added.id, added.name]])
  })
  it.each(['Headache', 'headache', 'HEADACHE', ' Headache ', '  HEADACHE  '])('refuses %j as a duplicate, ignoring case and spacing', async (name) => {
    const before = await db.complaint.count(), audits = await db.auditEvent.count()
    for (const who of [actor('ADMIN'), actor()]) {
      const response = await create(name, who)
      expect([response.status, response.body.error.code]).toEqual([409, 'COMPLAINT_ALREADY_EXISTS'])
    }
    expect(await db.complaint.count()).toBe(before)
    expect(await db.auditEvent.count()).toBe(audits)
  })
  it('refuses a duplicate of an inactive complaint with its own code, and never reactivates it', async () => {
    const complaint = await newComplaint('Inactive duplicate')
    await send('post', `${base}/${complaint.id}/deactivate`, {}, actor('ADMIN'))
    const audits = await db.auditEvent.count()
    for (const who of [actor('ADMIN'), actor()]) {
      const response = await create(complaint.name.toUpperCase(), who)
      expect([response.status, response.body.error.code]).toEqual([409, 'COMPLAINT_EXISTS_INACTIVE'])
    }
    expect((await db.complaint.findUniqueOrThrow({ where: { id: complaint.id } })).active).toBe(false)
    expect(await db.complaint.count({ where: { name: { equals: complaint.name, mode: 'insensitive' } } })).toBe(1)
    expect(await db.auditEvent.count()).toBe(audits)
  })
  it('creates one entry when an administrator and a Medical Officer add the same complaint at once', async () => {
    const second = await newActor('DOCTOR_IN_CHARGE'), name = `Concurrent complaint ${randomUUID().slice(0, 8)}`
    const results = await Promise.all([create(name), create(name.toLowerCase(), second)])
    expect(results.map((result) => result.status).sort()).toEqual([201, 409])
    expect(await db.complaint.count({ where: { name: { equals: name, mode: 'insensitive' } } })).toBe(1)
  })
  it.each([{}, { name: '' }, { name: '   ' }, { name: 'x'.repeat(201) }, { name: 'Line\nbreak' }, { name: 'Bell\u0007' }, { name: 'Valid', active: false },
    { name: 'Valid', id: randomUUID() }, { name: 42 }])('validates new complaints %j', async (body) => {
    expect((await send('post', base, body, actor())).body.error.code).toBe('VALIDATION_ERROR')
  })
})

describe('catalog administration', () => {
  it('deactivates and reactivates, audited once per real change; an inactive complaint is not offered', async () => {
    const complaint = await newComplaint('Toggle'), admin = actor('ADMIN')
    const off = await send('post', `${base}/${complaint.id}/deactivate`, {}, admin)
    expect(off.body.data.complaint).toMatchObject({ id: complaint.id, name: complaint.name, active: false })
    expect((await read(`${base}/options`)).body.data.items.map((item: { id: string }) => item.id)).not.toContain(complaint.id)
    const again = await send('post', `${base}/${complaint.id}/deactivate`, {}, admin)
    expect(again.status).toBe(200)
    expect(await db.auditEvent.count({ where: { requestId: again.headers['x-request-id'] } })).toBe(0)
    expect((await send('post', `${base}/${complaint.id}/reactivate`, {}, admin)).body.data.complaint.active).toBe(true)
    expect((await read(`${base}/options`)).body.data.items.map((item: { id: string }) => item.id)).toContain(complaint.id)
    const events = await db.auditEvent.findMany({ where: { entityId: complaint.id }, orderBy: { createdAt: 'asc' } })
    expect(events.map((event) => [event.action, event.entityType, event.metadata])).toEqual([
      ['COMPLAINT_CREATED', 'COMPLAINT', { source: 'API' }], ['COMPLAINT_DEACTIVATED', 'COMPLAINT', { source: 'API' }], ['COMPLAINT_REACTIVATED', 'COMPLAINT', { source: 'API' }]])
  })
  it('lists by status and search, and has no rename or delete route', async () => {
    const admin = actor('ADMIN'), tag = randomUUID().slice(0, 6)
    const made = [await create(`Alpha ${tag}`), await create(`beta ${tag}`)].map((response) => response.body.data.complaint)
    await send('post', `${base}/${made[1].id}/deactivate`, {}, admin)
    const list = async (query: string) => (await read(`${base}?${query}`, admin)).body.data.items.map((item: { name: string }) => item.name)
    expect(await list(`search=${tag}&status=all`)).toEqual([`Alpha ${tag}`, `beta ${tag}`])
    expect(await list(`search=${tag}`)).toEqual([`Alpha ${tag}`])
    expect(await list(`search=${tag}&status=inactive`)).toEqual([`beta ${tag}`])
    expect((await send('patch', `${base}/${made[0].id}`, { name: 'Renamed' }, admin)).status).toBe(404)
    expect((await send('delete', `${base}/${made[0].id}`, {}, admin)).status).toBe(404)
    expect((await send('post', `${base}/${randomUUID()}/deactivate`, {}, admin)).body.error.code).toBe('COMPLAINT_NOT_FOUND')
  })
})

describe('complaints on clinical records', () => {
  it('records several complaints in entered order, each with the catalog name as recorded', async () => {
    const names = ['Fever', 'Headache', 'General Body Pain']
    const encounter = await record(await Promise.all(names.map(complaintId)))
    expect(encounter.complaints.map((item) => item.description)).toEqual(names)
    expect(encounter.complaints.every((item) => item.complaintId)).toBe(true)
  })
  it('refuses unknown, typed and newly inactive complaints, writing nothing; keeps one already on the draft', async () => {
    const admission = await admitted(), inactive = await newComplaint('Withdrawn complaint')
    await send('post', `${base}/${inactive.id}/deactivate`, {}, actor('ADMIN'))
    const attempt = (complaints: object[]) => send('post', '/api/v1/encounters', { admissionId: admission.id, complaints })
    expect((await attempt([{ complaintId: randomUUID() }])).body.error.code).toBe('COMPLAINT_NOT_FOUND')
    expect((await attempt([{ complaintId: inactive.id }])).body.error.code).toBe('COMPLAINT_INACTIVE')
    expect((await attempt([{ description: 'Typed complaint' }])).body.error.code).toBe('VALIDATION_ERROR')
    expect(await db.encounter.count({ where: { admissionId: admission.id } })).toBe(0)
    // Deactivated after it was recorded on a draft: the draft keeps it through other edits.
    const phasing = await newComplaint('Phasing out'), draft = await record([phasing.id])
    await send('post', `${base}/${phasing.id}/deactivate`, {}, actor('ADMIN'))
    const kept = await send('patch', `/api/v1/encounters/${draft.id}`, { complaints: [{ complaintId: phasing.id }, { complaintId: await complaintId('Fever') }] })
    expect(kept.status).toBe(200)
    expect(kept.body.data.encounter.complaints.map((item: Recorded) => item.description)).toEqual([phasing.name, 'Fever'])
  })
  it('keeps finalized complaints permanent, through the API and directly, and readable after deactivation', async () => {
    const complaint = await newComplaint('Historical'), encounter = await record([complaint.id])
    expect((await send('post', `/api/v1/encounters/${encounter.id}/finalize`, {})).status).toBe(200)
    const before = await db.encounterComplaint.findMany({ where: { encounterId: encounter.id } })
    expect((await send('patch', `/api/v1/encounters/${encounter.id}`, { complaints: [] })).body.error.code).toBe('ENCOUNTER_FINALIZED')
    await expect(db.encounterComplaint.update({ where: { id: before[0]!.id }, data: { complaintId: await complaintId('Fever'), description: 'Fever' } })).rejects.toThrow()
    await expect(db.encounterComplaint.delete({ where: { id: before[0]!.id } })).rejects.toThrow()
    await send('post', `${base}/${complaint.id}/deactivate`, {}, actor('ADMIN'))
    const detail = (await read(`/api/v1/encounters/${encounter.id}`)).body.data.encounter
    expect(detail.complaints.map((item: Recorded) => [item.complaintId, item.description])).toEqual([[complaint.id, complaint.name]])
    expect(await db.encounterComplaint.findMany({ where: { encounterId: encounter.id } })).toEqual(before)
  })
  it('keeps complaints typed before the catalog: readable, untouched by other edits, replaceable on a draft', async () => {
    const draft = await record([], { clinicalNotes: 'Draft with an older complaint' })
    await db.$executeRawUnsafe('ALTER TABLE "EncounterComplaint" DISABLE TRIGGER encounter_complaint_catalog')
    try {
      await db.encounterComplaint.create({ data: { encounterId: draft.id, description: 'Older typed complaint' } })
    } finally { await db.$executeRawUnsafe('ALTER TABLE "EncounterComplaint" ENABLE TRIGGER encounter_complaint_catalog') }
    const path = `/api/v1/encounters/${draft.id}`
    expect((await read(path)).body.data.encounter.complaints).toEqual([expect.objectContaining({ complaintId: null, description: 'Older typed complaint' })])
    expect((await send('patch', path, { clinicalNotes: 'Other changes keep it' })).body.data.encounter.complaints).toHaveLength(1)
    const replaced = await send('patch', path, { complaints: [{ complaintId: await complaintId('Coughs') }] })
    expect(replaced.body.data.encounter.complaints.map((item: Recorded) => item.description)).toEqual(['Coughs'])
  })
  it('enforces catalog rules in the database: names unique ignoring case, tidy and permanent; never deleted once recorded', async () => {
    await expect(db.complaint.create({ data: { name: 'FEVER' } })).rejects.toThrow()
    for (const name of [' Padded', 'Double  space', 'Tab\tname', '']) await expect(db.complaint.create({ data: { name } })).rejects.toThrow()
    const complaint = await newComplaint('Permanent')
    await expect(db.complaint.update({ where: { id: complaint.id }, data: { name: 'Renamed complaint' } })).rejects.toThrow(/permanent/)
    await record([complaint.id])
    await expect(db.complaint.delete({ where: { id: complaint.id } })).rejects.toThrow()
    expect(await db.complaint.count({ where: { id: complaint.id } })).toBe(1)
  })
})

describe('complaint privacy', () => {
  it('keeps complaint names out of logs and audit metadata', async () => {
    const name = `Logged complaint ${randomUUID().slice(0, 6)}`
    await create(name, actor())
    await record([await complaintId('Menstrual Pain')])
    expect(logs).not.toMatch(/Logged complaint|Menstrual/)
    const metadata = await db.auditEvent.findMany({ where: { entityType: { in: ['COMPLAINT', 'ENCOUNTER'] } }, select: { metadata: true } })
    expect(metadata.length).toBeGreaterThan(0)
    expect(JSON.stringify(metadata)).not.toMatch(/Logged complaint|Menstrual|Fever|Headache/)
  })
  it('shows a complaint addition in Staff Activity as a plain sentence, without the complaint name', async () => {
    const name = `Activity complaint ${randomUUID().slice(0, 6)}`
    expect((await create(name, actor())).status).toBe(201)
    const events = await read('/api/v1/staff-activity/events?period=today&category=catalog&limit=50', actor('ADMIN'))
    expect(events.status).toBe(200)
    const text = JSON.stringify(events.body.data)
    expect(text).toContain('Added a complaint to the catalog')
    expect(text).not.toContain(name)
  })
})
