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
import { pdfPages, pdfText } from './helpers/pdf-text.js'
import type { PatientSex, StaffRole } from '../src/generated/prisma/client.js'

// Phase 19I: the patient register, the admissions and discharges register and the clinical reports
// (individual PDFs and the clinical activity summary): permissions for every role, exact contents,
// finalized-only clinical data, row limits, caching, audit and Staff Activity. Fixtures are in March
// 2022, a period no other fixture uses, with synthetic names only.
const db = testDatabase(), env = isolatedTestEnvironment(), api = '/api/v1/reports'
type Actor = { id: string; cookie: string; csrf: string }
const actors = new Map<string, Actor>()
const actor = (key: StaffRole | 'MO2' | 'TEMPORARY' = 'ADMIN') => actors.get(key)!
let hash: string, logs = '', app: ReturnType<typeof createApp>
const tag = randomUUID().slice(0, 6), from = '2022-03-01T00:00:00Z', to = '2022-04-01T00:00:00Z'
const period = (extra: Record<string, string> = {}) => new URLSearchParams({ from, to, ...extra }).toString()
const read = (path: string, who: Actor = actor()) => request(app).get(path).set('Cookie', who.cookie)
const binary = (path: string, who: Actor = actor()) => read(path, who).buffer(true).parse((res, callback) => {
  const chunks: Buffer[] = []; res.on('data', (chunk: Buffer) => chunks.push(chunk)); res.on('end', () => callback(null, Buffer.concat(chunks)))
})
const ids = { patients: {} as Record<string, string>, admissions: {} as Record<string, string>, records: {} as Record<string, string> }
const daysAgo = (days: number) => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10)

async function newActor(key: string, role: StaffRole, mustChangePassword = false): Promise<Actor> {
  const user = await db.staffUser.create({ data: { firstName: 'Synthetic', lastName: `${key}${tag}`, email: `${randomUUID()}@example.test`, staffNumber: `STF-${`R${tag}${key}`.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 32)}`,
    role, status: 'ACTIVE', passwordHash: hash, passwordChangedAt: new Date(), mustChangePassword } })
  const session = await db.$transaction((tx) => createSession(tx, user.id))
  return { id: user.id, cookie: `medicare_session=${session.token}`, csrf: session.session.csrfToken }
}
async function patient(key: string, firstName: string, lastName: string, sex: PatientSex | null, createdAt: string, dateOfBirth: string | null = null) {
  const created = await db.patient.create({ data: { firstName, lastName: `${lastName}${tag}`, sex, createdAt: new Date(createdAt), createdById: actor().id,
    dateOfBirth: dateOfBirth ? new Date(`${dateOfBirth}T00:00:00Z`) : null } })
  ids.patients[key] = created.id
  return created
}
async function admit(key: string, patientKey: string, room: string, admittedAt: string) {
  const admission = await db.admission.create({ data: { patientId: ids.patients[patientKey]!, roomNumber: room, admittedAt: new Date(admittedAt), admittedById: actor().id,
    rooms: { create: { roomNumber: room, assignedAt: new Date(admittedAt), assignedById: actor().id } } } })
  ids.admissions[key] = admission.id
  return admission
}
async function discharge(key: string, at: string, notes: string | null = null) {
  const id = ids.admissions[key]!
  await db.$transaction([db.admissionRoomHistory.updateMany({ where: { admissionId: id, endedAt: null }, data: { endedAt: new Date(at) } }),
    db.admission.update({ where: { id }, data: { status: 'DISCHARGED', dischargedAt: new Date(at), dischargedById: actor('DOCTOR_IN_CHARGE').id, dischargeNotes: notes } })])
}
async function record(key: string, admissionKey: string, occurredAt: string, notes: string, options: { finalize?: boolean; clinician?: Actor; complaints?: string[] } = {}) {
  const admission = await db.admission.findUniqueOrThrow({ where: { id: ids.admissions[admissionKey]! } }), doctor = options.clinician ?? actor('DOCTOR_IN_CHARGE')
  const complaints = await Promise.all((options.complaints ?? ['Fever']).map((name) => db.complaint.findFirstOrThrow({ where: { name } })))
  const paracetamol = await db.medication.findFirstOrThrow({ where: { name: 'Paracetamol' } })
  const created = await db.encounter.create({ data: { patientId: admission.patientId, admissionId: admission.id, createdById: doctor.id, clinicianId: doctor.id,
    occurredAt: new Date(occurredAt), clinicalNotes: notes, historySummary: `History ${notes}`, treatmentPlan: `Plan ${notes}`,
    complaints: { create: complaints.map((entry, index) => ({ complaintId: entry.id, description: entry.name, createdAt: new Date(Date.now() + index) })) },
    diagnoses: { create: [{ description: `Diagnosis ${notes}`, code: 'B54', notes: `Diagnosis notes ${notes}` }] },
    medications: { create: [{ medicationId: paracetamol.id, medicine: paracetamol.name, strength: '500 mg', dose: '2 tablets', route: 'Oral', frequency: 'Three times daily', duration: '3 days', notes: `Instructions ${notes}` }] } } })
  if (options.finalize) await db.encounter.update({ where: { id: created.id }, data: { status: 'REVIEWED', reviewedAt: new Date(new Date(occurredAt).getTime() + 3600000) } })
  ids.records[key] = created.id
  return created
}

beforeAll(async () => {
  hash = await hashPassword('Synthetic report export passphrase')
  for (const role of ['ADMIN', 'RECORDS_OFFICER', 'DOCTOR_IN_CHARGE'] as const) actors.set(role, await newActor(role, role))
  actors.set('MO2', await newActor('MO2', 'DOCTOR_IN_CHARGE')); actors.set('TEMPORARY', await newActor('TEMPORARY', 'ADMIN', true))
  // Patients registered in March 2022 (one in February, outside the period).
  await patient('infant', 'Ɛfua', 'Infanttest', 'FEMALE', `${daysAgo(5)}T09:00:00Z`, daysAgo(10))
  await patient('noBirth', 'Kofi', 'Registertest', 'MALE', '2022-03-04T09:00:00Z')
  await patient('legacy', 'Ɖzidzɔ', 'Registertest', null, '2022-03-05T09:00:00Z', '1980-06-15')
  await db.patient.update({ where: { id: ids.patients.legacy! }, data: { archivedAt: new Date('2022-03-20T09:00:00Z') } })
  await patient('current', 'Yaw', 'Registertest', 'MALE', '2022-03-06T09:00:00Z', '1975-01-02')
  await patient('returning', 'Ama', 'Returning', 'FEMALE', '2022-03-01T07:00:00Z', '1990-02-01')
  await patient('earlier', 'Kwabena', 'Earlier', 'MALE', '2022-02-10T09:00:00Z', '1960-04-04')
  // Admissions: a readmission (a short stay then a three-day stay), one still admitted, one admitted
  // before the period and discharged in it, and one more still admitted.
  await admit('short', 'returning', 'Ward B 2', '2022-03-02T08:00:00Z')
  await discharge('short', '2022-03-02T14:20:00Z')
  await admit('three', 'returning', 'Ward B 2', '2022-03-10T09:00:00Z')
  await record('final', 'three', '2022-03-11T10:00:00Z', 'SyntheticFinalNote', { complaints: ['Fever', 'Headache'] })
  // A complaint typed before the catalog existed is kept exactly as written (added while still a draft).
  await db.$executeRawUnsafe('ALTER TABLE "EncounterComplaint" DISABLE TRIGGER encounter_complaint_catalog')
  try {
    await db.$executeRaw`INSERT INTO "EncounterComplaint" ("encounterId", description) VALUES (${ids.records.final!}::uuid, 'Typed legacy complaint')`
  } finally { await db.$executeRawUnsafe('ALTER TABLE "EncounterComplaint" ENABLE TRIGGER encounter_complaint_catalog') }
  await db.encounter.update({ where: { id: ids.records.final! }, data: { status: 'REVIEWED', reviewedAt: new Date('2022-03-11T11:00:00Z') } })
  await db.encounter.create({ data: { patientId: ids.patients.returning!, admissionId: ids.admissions.three!, createdById: actor('DOCTOR_IN_CHARGE').id,
    clinicianId: actor('DOCTOR_IN_CHARGE').id, occurredAt: new Date('2022-03-12T10:00:00Z'), status: 'VOIDED', voidedAt: new Date(), voidReason: 'PrivateVoidReason', clinicalNotes: 'PrivateVoidedNote' } })
  await db.encounterAmendment.create({ data: { encounterId: ids.records.final!, authorId: actor('DOCTOR_IN_CHARGE').id, reason: 'SyntheticAmendReason', content: 'SyntheticAmendContent' } })
  await discharge('three', '2022-03-13T09:00:00Z', 'SyntheticDischargeNote')
  await admit('ongoing', 'current', 'Ward A 1', '2022-03-05T09:00:00Z')
  await record('other', 'ongoing', '2022-03-06T10:00:00Z', 'SyntheticOtherNote', { finalize: true, clinician: actor('MO2') })
  await record('draft', 'ongoing', '2022-03-07T10:00:00Z', 'PrivateDraftNote')
  await admit('beforePeriod', 'noBirth', 'Ward C 9', '2022-02-25T09:00:00Z')
  await discharge('beforePeriod', '2022-03-03T09:00:00Z')
  await admit('outsider', 'earlier', 'Ward C 3', '2022-03-20T09:00:00Z')
})
beforeEach(() => {
  logs = ''
  app = createApp({ env, prisma: db, checkDatabase: async () => {}, logger: createLogger('info', new Writable({
    write(chunk: Buffer, _encoding, callback) { logs += chunk.toString(); callback() },
  })) })
})
afterAll(disconnectDatabase)

describe('report permissions', () => {
  const operational = [`${api}/patient-register?${period()}`, `${api}/patient-register/export?${period({ format: 'csv' })}`,
    `${api}/admission-register?${period()}`, `${api}/admission-register/export?${period({ format: 'pdf' })}`, `${api}/management/export?${period({ format: 'csv' })}`]
  const clinical = () => [`${api}/clinical/activity?${period()}`, `${api}/clinical/activity/export?${period({ format: 'csv' })}`,
    `${api}/clinical/records/${ids.records.final}/export`, `${api}/clinical/admissions/${ids.admissions.three}/export`,
    `${api}/clinical/patients/${ids.patients.returning}/export?${period()}`]
  it('gives Administrators and Records Officers the operational reports and refuses them every clinical report', async () => {
    for (const role of ['ADMIN', 'RECORDS_OFFICER'] as const) {
      for (const path of operational) expect([role, path, (await binary(path, actor(role))).status]).toEqual([role, path, 200])
      for (const path of clinical()) {
        const refused = await read(path, actor(role))
        expect([role, path, refused.status, refused.body.error?.code]).toEqual([role, path, 403, 'FORBIDDEN'])
        expect(JSON.stringify(refused.body)).not.toMatch(/Synthetic|Returning|Registertest/)
      }
    }
  })
  it('gives Medical Officers the clinical reports and refuses them the operational registers', async () => {
    for (const path of clinical()) expect([path, (await binary(path, actor('DOCTOR_IN_CHARGE'))).status]).toEqual([path, 200])
    for (const path of operational) expect([path, (await read(path, actor('DOCTOR_IN_CHARGE'))).status]).toEqual([path, 403])
  })
  it('refuses signed-out requests and temporary-password accounts before any report is read', async () => {
    for (const path of [...operational, ...clinical()]) {
      expect((await request(app).get(path)).status).toBe(401)
      const temporary = await read(path, actor('TEMPORARY'))
      expect([path, temporary.status, temporary.body.error.code]).toEqual([path, 403, 'PASSWORD_CHANGE_REQUIRED'])
    }
  })
  it('records a refused export with the report and format only, and Staff Activity says so plainly', async () => {
    const before = await db.auditEvent.count({ where: { action: 'REPORT_EXPORT_DENIED', actorId: actor('RECORDS_OFFICER').id } })
    await read(`${api}/clinical/records/${ids.records.final}/export`, actor('RECORDS_OFFICER'))
    await read(`${api}/clinical/activity/export?${period({ format: 'csv' })}`, actor('RECORDS_OFFICER'))
    const denied = await db.auditEvent.findMany({ where: { action: 'REPORT_EXPORT_DENIED', actorId: actor('RECORDS_OFFICER').id }, orderBy: { createdAt: 'asc' } })
    expect(denied.length).toBe(before + 2)
    expect(denied.slice(-2).map((event) => [event.entityType, event.metadata])).toEqual([['REPORT', { source: 'API', report: 'CLINICAL', format: 'PDF' }],
      ['REPORT', { source: 'API', report: 'CLINICAL_ACTIVITY', format: 'CSV' }]])
    expect(denied.every((event) => event.entityId !== ids.records.final)).toBe(true)
  })
  it('validates filters strictly and refuses periods longer than a year', async () => {
    for (const query of [period({ sex: 'OTHER' }), period({ status: 'ARCHIVED' }), period({ search: 'x'.repeat(101) }), period({ patientId: randomUUID() }), period({ limit: '500' })]) {
      expect([query, (await read(`${api}/patient-register?${query}`)).body.error.code]).toEqual([query, 'VALIDATION_ERROR'])
    }
    expect((await read(`${api}/admission-register?${period({ basis: 'everything' })}`)).body.error.code).toBe('VALIDATION_ERROR')
    expect((await read(`${api}/patient-register/export?${period({ format: 'xlsx' })}`)).body.error.code).toBe('VALIDATION_ERROR')
    expect((await read(`${api}/clinical/activity/export?${period({ format: 'pdf' })}`, actor('DOCTOR_IN_CHARGE'))).body.error.code).toBe('VALIDATION_ERROR')
    const long = new URLSearchParams({ from: '2021-01-01T00:00:00Z', to: '2022-04-01T00:00:00Z' }).toString()
    expect((await read(`${api}/patient-register?${long}`)).body.error.code).toBe('REPORT_RANGE_TOO_LARGE')
    expect((await read(`${api}/clinical/records/not-a-uuid/export`, actor('DOCTOR_IN_CHARGE'))).body.error.code).toBe('VALIDATION_ERROR')
  })
})

describe('patient register', () => {
  const register = async (extra: Record<string, string> = {}) => (await read(`${api}/patient-register?${period(extra)}`)).body.data
  const numbers = async (extra: Record<string, string> = {}) => (await register({ limit: '100', ...extra })).rows.map((row: { name: string }) => row.name)
  it('lists every patient registered in the period, in registration order, with identity and current status only', async () => {
    const data = await register()
    expect(data.total).toBe(4); expect(data.pagination).toEqual({ page: 1, limit: 25, total: 4, totalPages: 1 })
    expect(data.rows.map((row: { name: string }) => row.name)).toEqual([`Ama Returning${tag}`, `Kofi Registertest${tag}`, `Ɖzidzɔ Registertest${tag}`, `Yaw Registertest${tag}`])
    expect(Object.keys(data.rows[0]).sort()).toEqual(['age', 'dateOfBirth', 'name', 'patientNumber', 'registeredAt', 'sex', 'status'])
    const byName = Object.fromEntries(data.rows.map((row: { name: string }) => [row.name.split(' ')[0], row]))
    expect(byName.Kofi).toMatchObject({ sex: 'MALE', dateOfBirth: null, age: 'Not recorded', status: 'NOT_ADMITTED' })
    expect(byName['Ɖzidzɔ']).toMatchObject({ sex: null, status: 'ARCHIVED' })
    expect(byName.Yaw).toMatchObject({ status: 'ADMITTED' })
    expect(JSON.stringify(data)).not.toMatch(/Synthetic\w*Note|Diagnosis|Paracetamol|Fever/)
  })
  it('filters by sex (including Not recorded), admission status and name or number, and pages the list', async () => {
    expect(await numbers({ sex: 'FEMALE' })).toEqual([`Ama Returning${tag}`])
    expect(await numbers({ sex: 'NOT_RECORDED' })).toEqual([`Ɖzidzɔ Registertest${tag}`])
    expect(await numbers({ status: 'ADMITTED' })).toEqual([`Yaw Registertest${tag}`])
    expect((await numbers({ status: 'NOT_ADMITTED' })).length).toBe(3)
    expect(await numbers({ search: `Yaw Registertest${tag}` })).toEqual([`Yaw Registertest${tag}`])
    const number = (await db.patient.findUniqueOrThrow({ where: { id: ids.patients.current! } })).patientNumber
    expect(await numbers({ search: number.slice(3, 15).toLowerCase() })).toEqual([`Yaw Registertest${tag}`])
    expect(await numbers({ search: '%' })).toEqual([])
    const second = await register({ limit: '2', page: '2' })
    expect([second.total, second.rows.length, second.pagination.totalPages]).toEqual([4, 2, 2])
  })
  it('exports exactly the filtered rows as CSV and PDF, named after the period, with the confidentiality notice', async () => {
    const csv = await binary(`${api}/patient-register/export?${period({ format: 'csv', sex: 'FEMALE' })}`)
    expect(csv.headers['content-disposition']).toBe('attachment; filename="osagyefocare-patient-register-2022-03.csv"')
    expect([csv.headers['cache-control'], csv.headers.pragma, csv.headers['content-type']]).toEqual(['no-store', 'no-cache', 'text/csv; charset=utf-8'])
    const lines = (csv.body as Buffer).toString('utf8').replace(/^﻿/, '').split('\r\n')
    expect(lines[0]).toBe('CONFIDENTIAL — AUTHORIZED HOSPITAL STAFF ONLY')
    const header = lines.indexOf(lines.find((line) => line.startsWith('Patient number,'))!)
    expect(lines.slice(header + 1).filter(Boolean).map((line) => line.split(',')[1])).toEqual([`Ama Returning${tag}`])
    const pdf = await binary(`${api}/patient-register/export?${period({ format: 'pdf' })}`)
    expect(pdf.headers['content-disposition']).toBe('attachment; filename="osagyefocare-patient-register-2022-03.pdf"')
    const text = pdfText(pdf.body as Buffer)
    for (const name of [`Kofi Registertest${tag}`, `Ɖzidzɔ Registertest${tag}`, 'CONFIDENTIAL — AUTHORIZED HOSPITAL STAFF ONLY', 'Archived']) expect(text).toContain(name)
  })
  it('gives a baby’s age in days (or months), not "0 years", on screen and in the PDF', async () => {
    const recent = new URLSearchParams({ from: `${daysAgo(29)}T00:00:00Z`, to: `${daysAgo(-1)}T00:00:00Z`, search: `Infanttest${tag}` }).toString()
    const data = (await read(`${api}/patient-register?${recent}`)).body.data
    expect(data.rows).toEqual([expect.objectContaining({ name: `Ɛfua Infanttest${tag}`, sex: 'FEMALE', age: '10 days', status: 'NOT_ADMITTED' })])
    expect(pdfText((await binary(`${api}/patient-register/export?${recent}&format=pdf`)).body)).toContain('10 days')
  })
  it('refuses an export larger than the limit with the row count, never a shortened file', async () => {
    const at = new Date('2022-06-15T09:00:00Z')
    await db.patient.createMany({ data: Array.from({ length: 5001 }, (_, index) => ({ firstName: 'Bulk', lastName: `Patient${index}`, createdAt: at, createdById: actor().id })) })
    const june = new URLSearchParams({ from: '2022-06-01T00:00:00Z', to: '2022-07-01T00:00:00Z', format: 'csv' }).toString()
    const refused = await read(`${api}/patient-register/export?${june}`)
    expect([refused.status, refused.body.error.code, refused.body.error.details]).toEqual([422, 'REPORT_TOO_LARGE', { rows: 5001, limit: 5000 }])
    // A PDF is for reading and printing: at most 2,000 rows (a CSV holds up to 5,000).
    const pdf = await read(`${api}/patient-register/export?${june.replace('format=csv', 'format=pdf')}`)
    expect([pdf.status, pdf.body.error.details]).toEqual([422, { rows: 5001, limit: 2000 }])
    expect((await read(`${api}/patient-register?${june.replace('&format=csv', '')}`)).body.data.total).toBe(5001)
    expect(await db.auditEvent.count({ where: { action: 'PATIENT_REGISTER_EXPORTED', metadata: { path: ['periodStart'], equals: '2022-06-01' } } })).toBe(0)
  })
})

describe('admissions and discharges register', () => {
  const admissions = async (extra: Record<string, string> = {}) => (await read(`${api}/admission-register?${period({ limit: '100', ...extra })}`)).body.data
  it('lists each admission in the period separately, counts a returning patient once, and measures stays exactly', async () => {
    const data = await admissions()
    expect(data.rows.map((row: { room: string }) => row.room)).toEqual(['Ward B 2', 'Ward A 1', 'Ward B 2', 'Ward C 3'])
    expect([data.total, data.patients]).toEqual([4, 3])
    expect(data.summary).toEqual({ admittedInPeriod: 4, dischargedInPeriod: 3, currentlyAdmitted: await db.admission.count({ where: { status: 'ADMITTED' } }) })
    const [short, ongoing, three] = data.rows
    expect(short).toMatchObject({ status: 'DISCHARGED', admittedAt: '2022-03-02T08:00:00.000Z', dischargedAt: '2022-03-02T14:20:00.000Z', lengthOfStay: { minutes: 380, hours: 6.3, text: '6 h 20 min', ongoing: false } })
    expect(three.lengthOfStay).toEqual({ minutes: 4320, hours: 72, text: '3 days', ongoing: false })
    expect(ongoing).toMatchObject({ status: 'ADMITTED', dischargedAt: null, lengthOfStay: { ongoing: true } })
    expect(Object.keys(short).sort()).toEqual(['admissionNumber', 'admittedAt', 'dischargedAt', 'lengthOfStay', 'name', 'patientNumber', 'room', 'sex', 'status'])
    expect(JSON.stringify(data)).not.toMatch(/SyntheticDischargeNote|dischargeNotes|Synthetic\w*Note|Fever/)
  })
  it('shows discharges in the period (whenever admitted) or everyone currently admitted', async () => {
    const discharged = await admissions({ basis: 'discharged' })
    expect(discharged.rows.map((row: { room: string }) => row.room)).toEqual(['Ward B 2', 'Ward C 9', 'Ward B 2'])
    const current = await admissions({ basis: 'current' })
    expect(current.rows.every((row: { status: string }) => row.status === 'ADMITTED')).toBe(true)
    expect(current.rows.map((row: { room: string }) => row.room)).toEqual(expect.arrayContaining(['Ward A 1', 'Ward C 3']))
  })
  it('filters by status, sex, room and name or admission number', async () => {
    const rooms = async (extra: Record<string, string>) => (await admissions(extra)).rows.map((row: { room: string }) => row.room)
    expect(await rooms({ status: 'ADMITTED' })).toEqual(['Ward A 1', 'Ward C 3'])
    expect(await rooms({ sex: 'FEMALE' })).toEqual(['Ward B 2', 'Ward B 2'])
    expect(await rooms({ room: 'ward c' })).toEqual(['Ward C 3'])
    expect(await rooms({ search: `Ama Returning${tag}` })).toEqual(['Ward B 2', 'Ward B 2'])
    const number = (await db.admission.findUniqueOrThrow({ where: { id: ids.admissions.outsider! } })).admissionNumber
    expect(await rooms({ search: number })).toEqual(['Ward C 3'])
  })
  it('exports landscape PDF and CSV without discharge notes or any clinical content', async () => {
    const pdf = await binary(`${api}/admission-register/export?${period({ format: 'pdf' })}`)
    expect(pdf.headers['content-disposition']).toBe('attachment; filename="osagyefocare-admissions-2022-03.pdf"')
    const [first] = pdfPages(pdf.body as Buffer), text = pdfText(pdf.body as Buffer)
    expect(first!.width).toBeGreaterThan(first!.height)
    for (const phrase of ['Admissions and discharges', '6 h 20 min', '3 days', 'so far', `Ama Returning${tag}`]) expect(text).toContain(phrase)
    const csv = (await binary(`${api}/admission-register/export?${period({ format: 'csv' })}`)).body.toString('utf8')
    expect(csv).toContain(',Ward B 2,2022-03-02 08:00,2022-03-02 14:20,6 h 20 min,6.3,Discharged')
    for (const body of [text, csv]) expect(body).not.toMatch(/SyntheticDischargeNote|Synthetic\w*Note|Diagnosis|Paracetamol/)
  })
})

describe('clinical reports (Medical Officers)', () => {
  const doctor = () => actor('DOCTOR_IN_CHARGE')
  it('exports one finalized record with its sections, amendments and discharge information, from stored data only', async () => {
    const response = await binary(`${api}/clinical/records/${ids.records.final}/export`, doctor())
    expect(response.status).toBe(200)
    const reference = (await db.encounter.findUniqueOrThrow({ where: { id: ids.records.final! } })).reference
    expect(response.headers['content-disposition']).toBe(`attachment; filename="osagyefocare-clinical-record-${reference}.pdf"`)
    expect(response.headers['content-disposition']).not.toMatch(/Ama|Returning|Diagnosis/)
    const text = pdfText(response.body as Buffer).replace(/\n/g, ' ')
    for (const phrase of [`Ama Returning${tag}`, 'Contains confidential patient medical information', 'Fever; Headache; Typed legacy complaint', 'SyntheticFinalNote',
      'Diagnosis SyntheticFinalNote (code B54)', 'Plan SyntheticFinalNote', 'Paracetamol', 'Three times daily', 'Instructions SyntheticFinalNote', 'SyntheticAmendReason',
      'SyntheticAmendContent', 'SyntheticDischargeNote', `Medical Officer: Synthetic DOCTOR_IN_CHARGE${tag}`]) expect(text).toContain(phrase)
    expect(text.indexOf('SyntheticAmendContent')).toBeGreaterThan(text.indexOf('Instructions SyntheticFinalNote'))
    expect(text).not.toMatch(/PrivateDraftNote|PrivateVoided|SyntheticOtherNote/)
  })
  it('never exports a draft or voided record, and says why', async () => {
    const draft = await read(`${api}/clinical/records/${ids.records.draft}/export`, doctor())
    expect([draft.status, draft.body.error.code]).toEqual([409, 'RECORD_NOT_FINALIZED'])
    const voided = await db.encounter.findFirstOrThrow({ where: { status: 'VOIDED', patientId: ids.patients.returning! } })
    expect((await read(`${api}/clinical/records/${voided.id}/export`, doctor())).body.error.code).toBe('RECORD_NOT_FINALIZED')
    expect((await read(`${api}/clinical/records/${randomUUID()}/export`, doctor())).body.error.code).toBe('ENCOUNTER_NOT_FOUND')
  })
  it('exports an admission’s finalized records only (drafts left out) and a patient’s history for a period', async () => {
    const admission = pdfText((await binary(`${api}/clinical/admissions/${ids.admissions.ongoing}/export`, doctor())).body)
    expect(admission).toContain('SyntheticOtherNote'); expect(admission).not.toContain('PrivateDraftNote')
    const history = pdfText((await binary(`${api}/clinical/patients/${ids.patients.returning}/export?${period()}`, doctor())).body)
    expect(history).toContain('SyntheticFinalNote'); expect(history).toContain('Admission ')
    const later = new URLSearchParams({ from: '2022-05-01T00:00:00Z', to: '2022-06-01T00:00:00Z' }).toString()
    expect(pdfText((await binary(`${api}/clinical/patients/${ids.patients.returning}/export?${later}`, doctor())).body))
      .toContain('No finalized clinical records were written for this patient in this period.')
    expect((await read(`${api}/clinical/patients/${randomUUID()}/export?${period()}`, doctor())).body.error.code).toBe('PATIENT_NOT_FOUND')
  })
  it('lists finalized records in the activity register (everyone’s or the Medical Officer’s own) and exports a summary CSV without narrative notes', async () => {
    const activity = async (extra: Record<string, string> = {}, who = doctor()) => (await read(`${api}/clinical/activity?${period(extra)}`, who)).body.data
    const all = await activity()
    expect(all.rows.map((row: { patientName: string }) => row.patientName)).toEqual([`Yaw Registertest${tag}`, `Ama Returning${tag}`])
    expect(all.rows[1]).toMatchObject({ complaints: ['Fever', 'Headache', 'Typed legacy complaint'], diagnoses: ['Diagnosis SyntheticFinalNote'], medicines: ['Paracetamol'], amendments: 1 })
    expect((await activity({ clinician: 'mine' })).rows.map((row: { patientName: string }) => row.patientName)).toEqual([`Ama Returning${tag}`])
    expect((await activity({ clinician: 'mine' }, actor('MO2'))).rows.map((row: { patientName: string }) => row.patientName)).toEqual([`Yaw Registertest${tag}`])
    expect((await activity({ search: 'Yaw' })).total).toBe(1)
    expect(JSON.stringify(all)).not.toMatch(/SyntheticFinalNote(?!")|PrivateDraftNote|History |Plan |Instructions |Diagnosis notes/)
    const csv = await binary(`${api}/clinical/activity/export?${period({ format: 'csv' })}`, doctor())
    expect(csv.headers['content-disposition']).toBe('attachment; filename="osagyefocare-clinical-activity-2022-03.csv"')
    const text = (csv.body as Buffer).toString('utf8')
    expect(text).toContain('Contains confidential patient medical information.')
    expect(text).toContain('Fever; Headache; Typed legacy complaint,Diagnosis SyntheticFinalNote,Paracetamol,1')
    expect(text).not.toMatch(/PrivateDraftNote|History Synthetic|Plan Synthetic|Instructions Synthetic|Diagnosis notes|SyntheticDischargeNote/)
  })
})

describe('export audit and privacy', () => {
  it('records each generated file once, with the report, format, rows, period and filter names, never values or contents', async () => {
    const before = new Date()
    await binary(`${api}/patient-register/export?${period({ format: 'csv', sex: 'FEMALE', search: 'Returning' })}`, actor('RECORDS_OFFICER'))
    await binary(`${api}/admission-register/export?${period({ format: 'pdf', basis: 'discharged', room: 'Ward' })}`, actor('RECORDS_OFFICER'))
    await binary(`${api}/clinical/records/${ids.records.final}/export`, actor('DOCTOR_IN_CHARGE'))
    await binary(`${api}/clinical/patients/${ids.patients.returning}/export?${period()}`, actor('DOCTOR_IN_CHARGE'))
    const events = await db.auditEvent.findMany({ where: { createdAt: { gte: before }, action: { in: ['PATIENT_REGISTER_EXPORTED', 'ADMISSIONS_REPORT_EXPORTED', 'CLINICAL_REPORT_EXPORTED'] } },
      orderBy: { createdAt: 'asc' } })
    expect(events.map((event) => [event.action, event.entityType, event.metadata])).toEqual([
      ['PATIENT_REGISTER_EXPORTED', 'REPORT', { source: 'API', format: 'CSV', rows: 1, periodStart: '2022-03-01', periodEnd: '2022-03-31', filters: ['sex', 'search'] }],
      ['ADMISSIONS_REPORT_EXPORTED', 'REPORT', { source: 'API', format: 'PDF', rows: 3, periodStart: '2022-03-01', periodEnd: '2022-03-31', filters: ['basis', 'room'] }],
      ['CLINICAL_REPORT_EXPORTED', 'ENCOUNTER', { source: 'API', format: 'PDF', scope: 'RECORD', rows: 1 }],
      ['CLINICAL_REPORT_EXPORTED', 'PATIENT', { source: 'API', format: 'PDF', scope: 'HISTORY', rows: 1, periodStart: '2022-03-01', periodEnd: '2022-03-31' }]])
    expect(events[2]!.entityId).toBe(ids.records.final); expect(events[3]!.entityId).toBe(ids.patients.returning)
    expect(JSON.stringify(events)).not.toMatch(/Returning|Ward|FEMALE|Synthetic/)
  })
  it('keeps names, search text and report contents out of the logs', async () => {
    await binary(`${api}/patient-register/export?${period({ format: 'pdf', search: 'Returning' })}`)
    await binary(`${api}/clinical/records/${ids.records.final}/export`, actor('DOCTOR_IN_CHARGE'))
    expect(logs).not.toMatch(/Returning|Registertest|SyntheticFinalNote|search=|%PDF|Paracetamol/)
  })
  it('shows exports in Staff Activity as plain sentences, without any report detail', async () => {
    await binary(`${api}/patient-register/export?${period({ format: 'csv' })}`, actor('RECORDS_OFFICER'))
    await binary(`${api}/clinical/activity/export?${period({ format: 'csv' })}`, actor('DOCTOR_IN_CHARGE'))
    await read(`${api}/clinical/records/${ids.records.final}/export`, actor('RECORDS_OFFICER'))
    const items = (await read('/api/v1/staff-activity/events?limit=50&category=reports')).body.data.items as Array<{ text: string; subject: unknown }>
    const texts = new Set(items.map((item) => item.text))
    for (const sentence of ['Exported a patient register report', 'Exported a clinical activity summary', 'Exported a clinical report', 'Exported an admissions report', 'Was refused a report export'])
      expect(texts.has(sentence), sentence).toBe(true)
    expect(JSON.stringify(items)).not.toMatch(/Returning|Registertest|Synthetic\w*Note|2022-03|CSV|PDF/)
  })
})
