import { describe, expect, it } from 'vitest'
import { ApiError } from '../src/api/client'
import { calculateAge, canManagePatients, canRegisterPatients, formatBirthDate, formInput, formValues, patientError, patientName, sexLabel, todayDate, validatePatientForm } from '../src/features/patients/patient-utils'
import { patient as basePatient } from './admission-fixtures'

describe('patient calendar dates and display', () => {
  it.each([
    ['2000-05-10', '2026-05-09', '25 years'], ['2000-05-10', '2026-05-10', '26 years'],
    ['2000-05-10', '2026-05-11', '26 years'], ['2025-01-01', '2026-01-01', '1 year'],
    ['2000-02-29', '2025-02-28', '24 years'],
    // Babies (Phase 19I): days under a month, completed months under a year, never "0 years".
    ['2026-01-01', '2026-01-01', '0 days'], ['2026-01-01', '2026-01-02', '1 day'], ['2026-01-01', '2026-01-31', '30 days'],
    ['2026-01-01', '2026-02-01', '1 month'], ['2026-01-31', '2026-02-28', '28 days'], ['2026-01-31', '2026-03-01', '1 month'],
    ['2025-12-26', '2026-11-25', '10 months'], ['2025-11-26', '2026-11-25', '11 months'], ['2025-11-25', '2026-11-25', '1 year'],
    ['2000-02-29', '2025-03-01', '25 years'], ['2000-02-29', '2024-02-29', '24 years'],
    ['2027-01-01', '2026-10-28', 'Not recorded'], ['2001-02-29', '2026-10-28', 'Not recorded'],
    [null, '2026-10-28', 'Not recorded'], ['0000-01-01', '2026-10-28', 'Not recorded'],
  ])('calculates %s on %s as %s', (dob, date, result) => expect(calculateAge(dob, date)).toBe(result))
  it('keeps calendar dates unshifted, including instants across UTC boundaries', () => {
    expect(formatBirthDate('2000-01-01')).toBe('1 January 2000'); expect(formatBirthDate('1968-09-08')).toBe('8 September 1968')
    expect(todayDate(new Date('2026-01-01T23:30:00-08:00'))).toBe('2026-01-02')
    expect(formInput({ ...formValues(), dateOfBirth: '2000-01-01' }).dateOfBirth).toBe('2000-01-01')
  })
  it('joins names without optional-name gaps or splitting names', () => {
    expect(patientName({ firstName: ' Mary Ann ', middleName: null, lastName: 'van der Berg' })).toBe('Mary Ann van der Berg')
  })
})
describe('patient form contract and permissions', () => {
  const values = { firstName: ' Amina ', middleName: ' ', lastName: ' Yusuf ', dateOfBirth: '', sex: 'FEMALE' as const }
  it('maps only the short registration fields, with no phone, and leaves unknown DOB optional', () => {
    expect(formInput(values)).toEqual({ firstName: 'Amina', middleName: null, lastName: 'Yusuf', dateOfBirth: null, sex: 'FEMALE' })
    expect(Object.keys(formValues()).sort()).toEqual(['dateOfBirth', 'firstName', 'lastName', 'middleName', 'sex'])
    expect(validatePatientForm(values)).toBeNull()
  })
  // Phase 19H: sex is required for new registrations; an existing patient's "Not recorded" may stay.
  it('requires sex for a new registration only, and labels an unrecorded sex plainly', () => {
    expect(validatePatientForm({ ...values, sex: '' }, undefined, true)).toBe('Choose the patient’s sex: Male or Female.')
    expect(validatePatientForm({ ...values, firstName: '', sex: '' }, undefined, true)).toBe('First and last names and sex are required.')
    expect(validatePatientForm({ ...values, sex: '' })).toBeNull()
    expect([sexLabel('MALE'), sexLabel('FEMALE'), sexLabel(null), sexLabel(undefined)]).toEqual(['Male', 'Female', 'Not recorded', 'Not recorded'])
    expect(formValues({ ...basePatient, sex: null }).sex).toBe('')
  })
  it.each([
    { firstName: ' ' }, { lastName: '' }, { firstName: 'x'.repeat(101) }, { middleName: 'x\n' },
    { dateOfBirth: '2026-10-29' }, { dateOfBirth: '2001-02-29' }, { dateOfBirth: '0000-01-01' },
  ])('rejects invalid input %j', (fields) => expect(validatePatientForm({ ...values, ...fields }, '2026-10-28')).not.toBeNull())
  it.each([['ADMIN', true], ['RECORDS_OFFICER', true], ['DOCTOR_IN_CHARGE', false]] as const)('maps %s management rights; every role registers', (role, result) => {
    expect(canManagePatients(role)).toBe(result); expect(canRegisterPatients(role)).toBe(true)
  })
  it('explains that an admitted patient must be discharged before archiving', () => {
    expect(patientError(new ApiError(409, 'raw', 'PATIENT_CURRENTLY_ADMITTED'))).toBe('This patient is currently admitted. Discharge the patient before archiving the record.')
  })
  it('does not echo duplicate patient details or internal errors', () => {
    const message = patientError(new ApiError(409, 'private other patient', 'POSSIBLE_DUPLICATE_PATIENT'))
    expect(message).toContain('matching details'); expect(message).not.toContain('private')
    expect(patientError(new ApiError(500, 'Prisma stack'))).not.toContain('Prisma')
  })
})
