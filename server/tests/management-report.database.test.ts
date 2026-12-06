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
import type { PatientSex, StaffRole } from '../src/generated/prisma/client.js'
import { pdfPages, pdfText } from './helpers/pdf-text.js'

// Phase 19H/19I: the decision-ready management report (aggregate counts for a period) and its PDF and
// CSV exports. Activity is seeded in May 2023, a period no other fixture touches, so every count is exact.
const db = testDatabase(), env = isolatedTestEnvironment(), base = '/api/v1/reports/management'
type Actor = { id: string; cookie: string; csrf: string }
const actors = new Map<StaffRole, Actor>()
const actor = (role: StaffRole = 'ADMIN') => actors.get(role)!
let hash: string, logs = '', app: ReturnType<typeof createApp>, injected = ''
const from = '2023-05-01T00:00:00Z', to = '2023-06-01T00:00:00Z'
const query = (extra: Record<string, string> = {}, start = from, end = to) => new URLSearchParams({ from: start, to: end, bucket: 'week', ...extra }).toString()
const read = (path: string, who = actor()) => request(app).get(path).set('Cookie', who.cookie)
const binary = (path: string, who = actor()) => read(path, who).buffer(true).parse((res, callback) => {
  const chunks: Buffer[] = []; res.on('data', (chunk: Buffer) => chunks.push(chunk)); res.on('end', () => callback(null, Buffer.concat(chunks)))
})
async function newActor(role: StaffRole): Promise<Actor> {
  const user = await db.staffUser.create({ data: { firstName: 'PrivateStaff', lastName: 'Management', email: `${randomUUID()}@example.test`,
    role, status: 'ACTIVE', passwordHash: hash, passwordChangedAt: new Date() } })
  const session = await db.$transaction((tx) => createSession(tx, user.id))
  return { id: user.id, cookie: `medicare_session=${session.token}`, csrf: session.session.csrfToken }
}
const patient = (createdAt: string, sex: PatientSex | null = null) => db.patient.create({ data: { firstName: 'PrivatePatient', lastName: `Name-${randomUUID()}`,
  phone: '+233241234567', sex, createdAt: new Date(createdAt), createdById: actor().id } })
async function stay(admittedAt: string, sex: PatientSex | null, dischargedAt?: string) {
  const person = await patient('2020-01-01T00:00:00Z', sex)
  const admission = await db.admission.create({ data: { patientId: person.id, roomNumber: 'PrivateRoom 7', admittedAt: new Date(admittedAt), admittedById: actor().id,
    rooms: { create: { roomNumber: 'PrivateRoom 7', assignedAt: new Date(admittedAt), assignedById: actor().id } } } })
  if (dischargedAt) await db.$transaction([
    db.admissionRoomHistory.updateMany({ where: { admissionId: admission.id, endedAt: null }, data: { endedAt: new Date(dischargedAt) } }),
    db.admission.update({ where: { id: admission.id }, data: { status: 'DISCHARGED', dischargedAt: new Date(dischargedAt), dischargedById: actor('DOCTOR_IN_CHARGE').id } }),
  ])
}
const complaint = async (name: string) => db.complaint.findFirstOrThrow({ where: { name } })
// A clinical record with catalog complaints (written as a draft, optionally finalized).
async function clinical(occurredAt: string, names: string[], finalize = false) {
  const person = await patient('2020-01-01T00:00:00Z'), doctor = actor('DOCTOR_IN_CHARGE')
  const entries = await Promise.all(names.map(complaint))
  const record = await db.encounter.create({ data: { patientId: person.id, createdById: doctor.id, clinicianId: doctor.id, occurredAt: new Date(occurredAt),
    clinicalNotes: 'PrivateClinicalNotes', complaints: { create: entries.map((entry, index) => ({ complaintId: entry.id, description: entry.name, createdAt: new Date(Date.now() + index) })) },
    diagnoses: { create: [{ description: 'PrivateDiagnosisMalaria' }] } } })
  if (finalize) await db.encounter.update({ where: { id: record.id }, data: { status: 'REVIEWED', reviewedAt: new Date(occurredAt) } })
  return record
}

beforeAll(async () => {
  hash = await hashPassword('Synthetic management report passphrase')
  for (const role of ['ADMIN', 'RECORDS_OFFICER', 'DOCTOR_IN_CHARGE'] as const) actors.set(role, await newActor(role))
  // Registrations in May: 3 male, 2 female, 1 not recorded; one either side of the period.
  for (const sex of ['MALE', 'MALE', 'MALE', 'FEMALE', 'FEMALE', null] as const) await patient('2023-05-10T08:00:00Z', sex)
  await patient('2023-04-30T23:59:59.999Z', 'MALE'); await patient(to, 'FEMALE')
  // Admissions in May: 2 male, 1 female, 1 not recorded; discharges in May: 2 (one of an April admission).
  await stay('2023-05-02T09:00:00Z', 'MALE', '2023-05-05T09:00:00Z')
  await stay('2023-05-09T09:00:00Z', 'MALE')
  await stay('2023-05-20T09:00:00Z', 'FEMALE')
  await stay('2023-05-31T23:59:59.999Z', null)
  await stay('2023-04-28T09:00:00Z', 'FEMALE', '2023-05-01T00:00:00Z')
  await stay(to, 'MALE')
  // Complaints on clinical records in May: Fever 4 (one typed before the catalog), Chills, Coughs and
  // Headache 1 each, one other typed complaint; plus a record without complaints and a voided one.
  await clinical('2023-05-03T10:00:00Z', ['Fever', 'Headache'])
  await clinical('2023-05-04T10:00:00Z', ['Fever', 'Coughs'], true)
  await clinical('2023-05-21T10:00:00Z', ['Fever', 'Chills'])
  await clinical('2023-05-22T10:00:00Z', [])
  await clinical('2023-04-30T10:00:00Z', ['Fever', 'Headache'])
  const doctor = actor('DOCTOR_IN_CHARGE'), person = await patient('2020-01-01T00:00:00Z')
  await db.encounter.create({ data: { patientId: person.id, createdById: doctor.id, clinicianId: doctor.id, occurredAt: new Date('2023-05-06T10:00:00Z'),
    status: 'VOIDED', voidedAt: new Date(), voidReason: 'PrivateVoid' } })
  const legacy = await clinical('2023-05-07T10:00:00Z', [])
  await db.$executeRawUnsafe('ALTER TABLE "EncounterComplaint" DISABLE TRIGGER encounter_complaint_catalog')
  try {
    await db.encounterComplaint.create({ data: { encounterId: legacy.id, description: 'FEVER' } })
    await db.encounterComplaint.create({ data: { encounterId: legacy.id, description: 'PrivateTypedComplaint since Monday' } })
  } finally { await db.$executeRawUnsafe('ALTER TABLE "EncounterComplaint" ENABLE TRIGGER encounter_complaint_catalog') }
  // Chills is deactivated afterwards: its history is still counted.
  await db.complaint.update({ where: { id: (await complaint('Chills')).id }, data: { active: false } })
  // A complaint whose name would run as a spreadsheet formula, recorded once in May.
  injected = `=1+1 Synthetic ${randomUUID().slice(0, 6)}`
  await db.complaint.create({ data: { name: injected } })
  await clinical('2023-05-25T10:00:00Z', [injected])
})
beforeEach(() => {
  logs = ''
  app = createApp({ env, prisma: db, checkDatabase: async () => {}, logger: createLogger('info', new Writable({
    write(chunk: Buffer, _encoding, callback) { logs += chunk.toString(); callback() },
  })) })
})
afterAll(disconnectDatabase)

describe('management report contents', () => {
  it('counts registrations, admissions, discharges, clinical records and current admissions exactly', async () => {
    const response = await read(`${base}?${query()}`)
    expect(response.status).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
    const data = response.body.data
    expect(data.range).toEqual({ from: '2023-05-01T00:00:00.000Z', to: '2023-06-01T00:00:00.000Z', bucket: 'week', timezone: 'UTC' })
    expect(data.activity).toMatchObject({ registrations: 6, admissions: 4, discharges: 2, clinicalRecords: 6, finalizedRecords: 1, draftRecords: 5 })
    expect(data.activity.currentAdmissions).toBe(await db.admission.count({ where: { status: 'ADMITTED' } }))
    expect(data.empty).toBe(false)
  })
  it('counts Male, Female and Not recorded for registrations and admissions, never guessing', async () => {
    const { sex } = (await read(`${base}?${query()}`)).body.data
    expect(sex).toEqual({ registrations: { male: 3, female: 2, notRecorded: 1 }, admissions: { male: 2, female: 1, notRecorded: 1 } })
  })
  it('ranks recorded complaints, counts deactivated ones and exact typed matches, and lists no other typed text', async () => {
    const { complaints } = (await read(`${base}?${query()}`)).body.data
    expect(complaints.ranked).toEqual([{ name: 'Fever', count: 4, active: true }, { name: injected, count: 1, active: true }, { name: 'Chills', count: 1, active: false },
      { name: 'Coughs', count: 1, active: true }, { name: 'Headache', count: 1, active: true }].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })))
    expect(complaints).toMatchObject({ freeText: 1, total: 9, recordsWithComplaints: 5 })
    expect(JSON.stringify(complaints)).not.toMatch(/PrivateTyped|Monday|Diagnosis|Malaria/)
  })
  it('groups the admission and discharge trend by the chosen period', async () => {
    const { series } = (await read(`${base}?${query()}`)).body.data
    expect(series.map((row: { period: string }) => row.period)).toEqual(['2023-05-01', '2023-05-08', '2023-05-15', '2023-05-22', '2023-05-29'])
    expect(series.reduce((sum: number, row: { admissions: number }) => sum + row.admissions, 0)).toBe(4)
    expect(series.reduce((sum: number, row: { discharges: number }) => sum + row.discharges, 0)).toBe(2)
    expect(series.reduce((sum: number, row: { registrations: number }) => sum + row.registrations, 0)).toBe(6)
  })
  it('reports an empty period as empty, without inventing activity', async () => {
    const data = (await read(`${base}?${query({}, '2001-01-01T00:00:00Z', '2001-01-08T00:00:00Z')}`)).body.data
    expect(data.empty).toBe(true)
    expect(data.activity).toMatchObject({ registrations: 0, admissions: 0, discharges: 0, clinicalRecords: 0, finalizedRecords: 0, draftRecords: 0 })
    expect(data.complaints).toEqual({ ranked: [], freeText: 0, total: 0, recordsWithComplaints: 0 })
  })
  it('contains aggregate counts only: no names, numbers, notes, diagnoses, rooms or medicines', async () => {
    const text = JSON.stringify((await read(`${base}?${query()}`)).body)
    expect(text).not.toMatch(/PrivatePatient|Name-|PT-[0-9A-F]{8}|233241234567|PrivateClinical|Diagnosis|Malaria|PrivateRoom|Paracetamol|PrivateTyped|@example.test|patientId|encounterId/)
  })
})

describe('management report exports', () => {
  it('exports a valid, readable PDF named after the period', async () => {
    const response = await binary(`${base}/export?${query({ format: 'pdf' })}`)
    expect(response.status).toBe(200)
    expect(response.headers['content-type']).toBe('application/pdf')
    expect(response.headers['content-disposition']).toBe('attachment; filename="osagyefocare-management-report-2023-05.pdf"')
    expect(response.headers['cache-control']).toBe('no-store')
    const pdf = response.body as Buffer, raw = pdf.toString('latin1')
    expect(raw.startsWith('%PDF-1.7')).toBe(true); expect(raw.trimEnd().endsWith('%%EOF')).toBe(true)
    // Every cross-reference offset points at its object, so readers open the file without repair.
    const xref = Number(/startxref\n(\d+)/.exec(raw)![1])
    expect(raw.slice(xref, xref + 4)).toBe('xref')
    const entries = raw.slice(xref).split('\n').slice(3).filter((line) => / 00000 n $/.test(line))
    entries.forEach((line, index) => expect(raw.slice(Number(line.slice(0, 10)), Number(line.slice(0, 10)) + `${index + 1} 0 obj`.length)).toBe(`${index + 1} 0 obj`))
    const pages = pdfPages(pdf), text = pdfText(pdf)
    for (const phrase of ['OsagyefoCare Infirmary Records', 'Kwame Nkrumah Hall Infirmary', 'Management report', 'Reporting period: 1 May 2023 – 31 May 2023 (Ghana calendar dates)',
      'Patient activity', 'Patient sex', 'Most common complaints', 'Admissions and discharges by week', `Page 1 of ${pages.length}`, 'Not recorded', 'Fever',
      'Chills (no longer offered)', 'Recorded as free text before the complaint list', '1 finalized · 5 draft', 'How these figures are counted'])
      expect(text).toContain(phrase)
    expect(text).not.toMatch(/PrivatePatient|PT-[0-9A-F]{8}|PrivateClinical|Malaria|PrivateTyped|PrivateRoom|CONFIDENTIAL/)
  })
  it('exports a UTF-8 CSV with one tidy table that Excel can filter, guarding formula cells', async () => {
    const response = await binary(`${base}/export?${query({ format: 'csv' })}`)
    expect(response.status).toBe(200)
    expect(response.headers['content-type']).toBe('text/csv; charset=utf-8')
    expect(response.headers['content-disposition']).toBe('attachment; filename="osagyefocare-management-report-2023-05.csv"')
    const bytes = response.body as Buffer
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const lines = bytes.toString('utf8').slice(1).split('\r\n')
    expect(lines[0]).toBe('Section,Item,Value,Percentage')
    for (const line of ['Report,Period start (Ghana date),2023-05-01,', 'Report,"Period end (Ghana date, inclusive)",2023-05-31,', 'Patient activity,Patients registered,6,',
      'Patient activity,Clinical records written - finalized,1,', 'Patient activity,Clinical records written - drafts,5,',
      'Patient activity,Admissions,4,', 'Patient activity,Discharges,2,', 'Patient sex - patients registered,Male,3,50', 'Patient sex - patients registered,Not recorded,1,16.7',
      'Patient sex - admissions,Female,1,25', 'Complaints,Fever,4,44.4', 'Complaints,Chills,1,11.1', 'Complaints,Recorded as free text before the complaint list,1,11.1',
      'Complaints,Total complaints recorded,9,100', 'Trend - admissions,2023-05-01,1,']) expect(lines).toContain(line)
    expect(lines).toContain(`Complaints,'${injected},1,11.1`)
    expect(lines.every((line) => line === '' || line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).length === 4)).toBe(true)
    expect(bytes.toString('utf8')).not.toMatch(/PrivatePatient|PT-[0-9A-F]{8}|PrivateClinical|Malaria|PrivateTyped|PrivateRoom/)
  })
  it('exports an empty period as a meaningful report that says nothing was recorded', async () => {
    const range = query({ format: 'csv' }, '2001-01-01T00:00:00Z', '2001-01-08T00:00:00Z')
    const csv = (await binary(`${base}/export?${range}`)).body.toString('utf8')
    expect(csv).toContain('Report,Note,No activity was recorded for this reporting period.,')
    const pdf = pdfText((await binary(`${base}/export?${range.replace('format=csv', 'format=pdf')}`)).body)
    expect(pdf).toContain('No activity was recorded for this reporting period')
    expect(pdf).toContain('No complaints were recorded on clinical records in this period.')
  })
})

describe('management report access', () => {
  it('serves Administrators and Records Officers; refuses Medical Officers and anonymous requests', async () => {
    for (const role of ['ADMIN', 'RECORDS_OFFICER'] as const) {
      expect((await read(`${base}?${query()}`, actor(role))).status).toBe(200)
      expect((await binary(`${base}/export?${query({ format: 'csv' })}`, actor(role))).status).toBe(200)
    }
    for (const path of [`${base}?${query()}`, `${base}/export?${query({ format: 'pdf' })}`]) {
      const refused = await read(path, actor('DOCTOR_IN_CHARGE'))
      expect([refused.status, refused.body.error.code]).toEqual([403, 'FORBIDDEN'])
      expect((await request(app).get(path)).status).toBe(401)
    }
  })
  it.each([
    ['a missing format', { format: undefined }], ['an unknown format', { format: 'xlsx' }], ['an extra field', { format: 'pdf', patientId: randomUUID() }],
  ])('refuses %s', async (_label, extra) => {
    const params = new URLSearchParams(query()); for (const [key, value] of Object.entries(extra)) if (value === undefined) params.delete(key); else params.set(key, value)
    expect((await read(`${base}/export?${params}`)).body.error.code).toBe('VALIDATION_ERROR')
  })
  it('validates the period like the other reports', async () => {
    expect((await read(`${base}?from=${from}`)).status).toBe(400)
    expect((await read(`${base}?${query({}, to, from)}`)).body.error.code).toBe('INVALID_REPORT_RANGE')
    expect((await read(`${base}?${query({}, '2022-01-01T00:00:00Z', '2023-06-01T00:00:00Z')}`)).body.error.code).toBe('REPORT_RANGE_TOO_LARGE')
  })
  it('audits each export (never a view) with safe metadata, records refusals, and keeps contents out of the logs', async () => {
    const before = await db.auditEvent.count()
    await read(`${base}?${query()}`)
    expect(await db.auditEvent.count()).toBe(before)
    await binary(`${base}/export?${query({ format: 'pdf' })}`); await binary(`${base}/export?${query({ format: 'csv' })}`)
    const events = await db.auditEvent.findMany({ where: { createdAt: { gte: new Date(Date.now() - 60000) }, action: 'MANAGEMENT_REPORT_EXPORTED' }, orderBy: { createdAt: 'asc' } })
    expect(events.slice(-2).map((event) => [event.actorId, event.entityType, event.metadata])).toEqual([
      [actor().id, 'REPORT', { source: 'API', format: 'PDF', periodStart: '2023-05-01', periodEnd: '2023-05-31' }],
      [actor().id, 'REPORT', { source: 'API', format: 'CSV', periodStart: '2023-05-01', periodEnd: '2023-05-31' }]])
    expect(await db.auditEvent.count()).toBe(before + 2)
    const refused = await binary(`${base}/export?${query({ format: 'pdf' })}`, actor('DOCTOR_IN_CHARGE'))
    expect(refused.status).toBe(403)
    const denied = await db.auditEvent.findFirstOrThrow({ where: { actorId: actor('DOCTOR_IN_CHARGE').id, action: 'REPORT_EXPORT_DENIED' }, orderBy: { createdAt: 'desc' } })
    expect([denied.entityType, denied.metadata]).toEqual(['REPORT', { source: 'API', report: 'MANAGEMENT', format: 'PDF' }])
    expect(logs).not.toMatch(/Fever|Headache|PrivatePatient|registrations|%PDF/)
  })
})

// Same synthetic database, range and inclusion rules: the dashboard must reconcile exactly.
it.each(['ADMIN', 'RECORDS_OFFICER', 'DOCTOR_IN_CHARGE'] as const)('%s dashboard complaints reconcile with management', async (role) => {
  const management = await read(`${base}?${query()}`)
  const dashboard = await read(`/api/v1/dashboard?${new URLSearchParams({ from, to })}`, actor(role))
  expect(dashboard.status).toBe(200)
  expect(dashboard.headers['cache-control']).toBe('no-store')
  expect(dashboard.body.data.complaints).toEqual(management.body.data.complaints)
  expect(JSON.stringify(dashboard.body.data.complaints)).not.toMatch(/Private|patientId|encounterId|description|diagnos|notes/i)
})
it('returns zero complaint totals for an empty dashboard period', async () => {
  const result = await read('/api/v1/dashboard?from=1990-01-01T00:00:00Z&to=1990-01-31T00:00:00Z')
  expect(result.status).toBe(200)
  expect(result.body.data.complaints).toEqual({ ranked: [], freeText: 0, total: 0, recordsWithComplaints: 0 })
})
