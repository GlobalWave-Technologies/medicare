import { describe, expect, it } from 'vitest'
import { hasPermission, permissions } from '../src/shared/authorization/permissions.js'
import { createPatientSchema, updatePatientSchema, patientQuerySchema, dateOfBirthSchema, phoneSchema } from '../src/modules/patients/patient.validation.js'

describe('domain permission policy', () => {
  // Phase 19A: every role registers and admits patients and changes rooms; only Medical Officers
  // (DOCTOR_IN_CHARGE) discharge and read or write clinical records; Records and Admin edit and
  // archive demographics and read operational reports; only Admin broadcasts.
  const all = ['ADMIN', 'RECORDS_OFFICER', 'DOCTOR_IN_CHARGE'] as const
  const policy: Record<(typeof permissions)[number], readonly (typeof all)[number][]> = {
    DASHBOARD_VIEW_ADMIN: ['ADMIN'], DASHBOARD_VIEW_RECORDS: ['RECORDS_OFFICER'], DASHBOARD_VIEW_CLINICAL: ['DOCTOR_IN_CHARGE'],
    REPORT_OPERATIONAL_VIEW: ['ADMIN', 'RECORDS_OFFICER'],
    // Phase 19I: clinical reports only for Medical Officers; never Administrators.
    REPORT_CLINICAL_EXPORT: ['DOCTOR_IN_CHARGE'],
    NOTIFICATION_READ_OWN: all, NOTIFICATION_MANAGE_OWN: all, NOTIFICATION_BROADCAST: ['ADMIN'],
    PATIENT_READ: all, PATIENT_CREATE: all, PATIENT_UPDATE: ['ADMIN', 'RECORDS_OFFICER'], PATIENT_ARCHIVE: ['ADMIN', 'RECORDS_OFFICER'],
    ADMISSION_READ: all, ADMISSION_CREATE: all, ADMISSION_UPDATE: all, ADMISSION_DISCHARGE: ['DOCTOR_IN_CHARGE'],
    CLINICAL_RECORD_READ: ['DOCTOR_IN_CHARGE'], CLINICAL_RECORD_CREATE: ['DOCTOR_IN_CHARGE'], CLINICAL_RECORD_AMEND: ['DOCTOR_IN_CHARGE'],
    MEDICATION_CATALOG_READ: ['ADMIN', 'DOCTOR_IN_CHARGE'], MEDICATION_CATALOG_ADD: ['ADMIN', 'DOCTOR_IN_CHARGE'], MEDICATION_CATALOG_MANAGE: ['ADMIN'],
    // Phase 19H: the complaint catalog follows the medication catalog; the Records Officer has none.
    COMPLAINT_CATALOG_READ: ['ADMIN', 'DOCTOR_IN_CHARGE'], COMPLAINT_CATALOG_ADD: ['ADMIN', 'DOCTOR_IN_CHARGE'], COMPLAINT_CATALOG_MANAGE: ['ADMIN'],
  }
  for (const role of all) {
    it.each(permissions)(`${role}: %s`, (permission) => {
      expect(hasPermission(role, permission)).toBe(policy[permission].includes(role))
    })
  }
  it('no longer grants any appointment or personal clinical-report permission', () => {
    expect(permissions.filter((permission) => /APPOINTMENT|CLINICAL_AGGREGATE/.test(permission))).toEqual([])
  })
})

describe('patient validation', () => {
  it.each(['2025-02-29', '2026-02-30', '2026-04-31', '2026-13-01', '2026-00-01', '0000-01-01',
    '1990-1-1', '1990-01-01T00:00:00Z', 'not-date', '9999-01-01'])('rejects invalid DOB %s', (value) => {
    expect(dateOfBirthSchema.safeParse(value).success).toBe(false)
  })
  it.each(['2000-02-29', '0001-01-01', '1880-01-01', new Date().toISOString().slice(0, 10)])('accepts calendar DOB %s', (value) => {
    expect(dateOfBirthSchema.parse(value)).toBe(value)
  })
  it.each([['+233 (24) 123-4567', '+233241234567'], ['00233 24 1234567', '+233241234567'],
    ['024 123 4567', '0241234567'], ['+44 20 7946 0958', '+442079460958'], ['+1 (212) 555-0123', '+12125550123']])(
    'normalizes phone %s without country guessing', (value, expected) => expect(phoneSchema.parse(value)).toBe(expected))
  it.each(['123', '+0123456789', '+233+241234567', 'phone12345678', '1234567890123456', '01234567 ext 2', '()', '---'])('rejects malformed phone %s', (value) => {
    expect(phoneSchema.safeParse(value).success).toBe(false)
  })
  // Phase 19H: sex is required at registration, Male or Female only; it can be corrected but not cleared.
  it.each([undefined, null, '', 'male', 'Female', 'OTHER', 'UNKNOWN', 'M', 0])('refuses sex %j at registration', (sex) => {
    expect(createPatientSchema.safeParse({ firstName: 'Ama', lastName: 'Synthetic', ...(sex === undefined ? {} : { sex }) }).success).toBe(false)
  })
  it.each(['MALE', 'FEMALE'])('accepts sex %s at registration and on update', (sex) => {
    expect(createPatientSchema.parse({ firstName: 'Ama', lastName: 'Synthetic', sex }).sex).toBe(sex)
    expect(updatePatientSchema.parse({ sex })).toEqual({ sex })
  })
  it('lets an update leave sex out but never clear it', () => {
    expect(updatePatientSchema.parse({ firstName: 'Ama' })).toEqual({ firstName: 'Ama' })
    expect(updatePatientSchema.safeParse({ sex: null }).success).toBe(false)
  })
  it('preserves legitimate name spelling and internal spacing', () => {
    expect(createPatientSchema.parse({ firstName: '  Ési  Ama ', middleName: ' 李 ', lastName: " O’Neill-Ababio ", sex: 'FEMALE' }))
      .toEqual({ firstName: 'Ési  Ama', middleName: '李', lastName: 'O’Neill-Ababio', sex: 'FEMALE' })
  })
  it.each(['', '   ', null])('normalizes empty optional fields %j to null', (value) => {
    expect(createPatientSchema.parse({ firstName: 'Ama', lastName: 'Synthetic', sex: 'FEMALE', middleName: value, dateOfBirth: value, phone: value }))
      .toMatchObject({ middleName: null, dateOfBirth: null, phone: null })
  })
  it('preserves omitted update fields and rejects an empty PATCH', () => {
    expect(updatePatientSchema.parse({ phone: '' })).toEqual({ phone: null })
    expect(updatePatientSchema.safeParse({}).success).toBe(false)
  })
  it.each(['email', 'sex', 'bloodGroup', 'residentialAddress', 'age', 'createdBy', 'createdById', 'patientNumber', 'archivedAt', 'id', 'updatedAt', 'createdAt', 'encounters'])('rejects unmodeled/immutable field %s', (field) => {
    expect(createPatientSchema.safeParse({ firstName: 'Ama', lastName: 'Synthetic', [field]: 'injected' }).success).toBe(false)
    expect(updatePatientSchema.safeParse({ [field]: 'injected' }).success).toBe(false)
  })
  it.each(['', ' '.repeat(3), 'A'.repeat(101), 'Name\nInjected', 'Name\u0000Injected', 'Name\u0085Injected'])('rejects invalid required names %j', (value) => {
    expect(createPatientSchema.safeParse({ firstName: value, lastName: 'Synthetic' }).success).toBe(false)
  })
  it.each([{ page: '0' }, { limit: '101' }, { page: '1.5' }, { archived: 'yes' }, { sort: 'passwordHash' },
    { search: { contains: 'x' } }, { search: 'a'.repeat(101) }, { role: 'ADMIN' }])('rejects unsafe list query %j', (value) => {
    expect(patientQuerySchema.safeParse(value).success).toBe(false)
  })
})
