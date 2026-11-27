import type { BackendRole } from '../../api/auth'
import { ApiError } from '../../api/client'
import type { CreatePatientInput, Patient, PatientSex } from '../../api/patients'

// Every role registers patients (Medical Officers too, so care never waits for the records office);
// Admin and Records Officers also edit demographics and archive or reactivate records.
export const canRegisterPatients = (role: BackendRole) => role === 'ADMIN' || role === 'RECORDS_OFFICER' || role === 'DOCTOR_IN_CHARGE'
export const canManagePatients = (role: BackendRole) => role === 'ADMIN' || role === 'RECORDS_OFFICER'
export const patientName = (patient: Pick<Patient, 'firstName' | 'middleName' | 'lastName'>) =>
  [patient.firstName, patient.middleName, patient.lastName].map((part) => part?.trim()).filter(Boolean).join(' ')
// Backend validation uses the current UTC calendar date. DOB itself is never shifted.
export const todayDate = (now = new Date()) => now.toISOString().slice(0, 10)
export function isCalendarDate(value: string) {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) || value.startsWith('0000')) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}
// The one age description used on every screen (the server's reports use the same rule): completed
// years; under one year, completed months; under one month, days. A baby is never "0 years". Worked
// out on calendar dates; a leap-day birthday advances on March 1 in non-leap years.
export function calculateAge(dob: string | null, today = todayDate()): string {
  if (!dob || !isCalendarDate(dob) || !isCalendarDate(today) || dob > today) return 'Not recorded'
  const [by, bm, bd] = dob.split('-').map(Number) as [number, number, number]
  const [ty, tm, td] = today.split('-').map(Number) as [number, number, number]
  const months = (ty - by) * 12 + (tm - bm) - (td < bd ? 1 : 0)
  if (months >= 12) { const years = Math.floor(months / 12); return `${years} ${years === 1 ? 'year' : 'years'}` }
  if (months >= 1) return `${months} ${months === 1 ? 'month' : 'months'}`
  const days = Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(by, bm - 1, bd)) / 86400000)
  return `${days} ${days === 1 ? 'day' : 'days'}`
}
// Written out ("8 September 1968"), never numeric: 08/09 reads as August or September depending on habit.
export const formatBirthDate = (dob: string | null) => dob && isCalendarDate(dob)
  ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${dob}T00:00:00Z`)) : 'Not recorded'
export const formatTimestamp = (value: string) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value))
// Registration is kept short: names and date of birth. A phone number is no longer collected; one
// recorded earlier stays on the record and is shown there.
// Sex as recorded; "Not recorded" for patients registered before it was asked (never guessed).
export const sexLabel = (sex: PatientSex | null | undefined) => sex === 'MALE' ? 'Male' : sex === 'FEMALE' ? 'Female' : 'Not recorded'
// sex is empty only while a new registration has not chosen yet, or for an existing patient whose sex was never recorded.
export type PatientFormValues = { firstName: string; middleName: string; lastName: string; dateOfBirth: string; sex: PatientSex | '' }
export const formValues = (patient?: Patient): PatientFormValues => ({
  firstName: patient?.firstName ?? '', middleName: patient?.middleName ?? '', lastName: patient?.lastName ?? '',
  dateOfBirth: patient?.dateOfBirth ?? '', sex: patient?.sex ?? '',
})
export const formInput = (values: PatientFormValues): CreatePatientInput => ({
  firstName: values.firstName.trim(), middleName: values.middleName.trim() || null,
  lastName: values.lastName.trim(), dateOfBirth: values.dateOfBirth || null, sex: values.sex as PatientSex,
})
// Send only fields edited in this form so a stale form cannot revert another user's change.
export function changedInput(values: PatientFormValues, initial: PatientFormValues): Partial<CreatePatientInput> {
  const next = formInput(values), previous = formInput(initial)
  return Object.fromEntries((Object.keys(next) as (keyof CreatePatientInput)[]).filter((key) => next[key] !== previous[key]).map((key) => [key, next[key]]))
}
// Sex is required for a new registration; an existing patient's "Not recorded" may stay as it is.
export function validatePatientForm(values: PatientFormValues, maximumDate = todayDate(), requireSex = false) {
  if (!values.firstName.trim() || !values.lastName.trim()) return requireSex && !values.sex ? 'First and last names and sex are required.' : 'First and last names are required.'
  if (requireSex && !values.sex) return 'Choose the patient’s sex: Male or Female.'
  if ([values.firstName, values.middleName, values.lastName].some((name) => name.trim().length > 100 || [...name].some((character) => {
    const code = character.codePointAt(0)!
    return code < 32 || (code >= 127 && code <= 159)
  }))) return 'Names must be at most 100 characters without control characters.'
  // DOB is optional in the real API; never invent a date for an existing patient.
  if (values.dateOfBirth && (!isCalendarDate(values.dateOfBirth) || values.dateOfBirth > maximumDate)) return 'Enter a valid date of birth on or before the allowed date.'
  return null
}
export function patientError(error: unknown): string {
  if (typeof error === 'string') return error
  if (!(error instanceof ApiError)) return 'Unable to contact the server. Please try again.'
  if (error.code === 'POSSIBLE_DUPLICATE_PATIENT') return 'A patient with matching details may already exist. Search all patient records, including archived patients, before registering or reactivating another patient.'
  if (error.status === 401) return 'Your session has expired. Please sign in again.'
  if (error.code === 'CSRF_INVALID') return 'Your security token needs refreshing. Please try again.'
  if (error.status === 403) return 'You do not have permission to perform this patient action.'
  if (error.status === 404) return 'Patient not found.'
  if (error.code === 'PATIENT_ARCHIVED') return 'This patient is archived. Reactivate the record before editing.'
  if (error.code === 'PATIENT_CURRENTLY_ADMITTED') return 'This patient is currently admitted. Discharge the patient before archiving the record.'
  if (error.code === 'VALIDATION_ERROR' || error.code === 'INVALID_PATIENT_DATA') return 'Please check the patient details, including the date of birth.'
  if (error.code === 'PATIENT_IDENTIFIER_CONFLICT') return 'The patient number could not be assigned. Please try again.'
  return 'The patient request could not be completed. Please try again.'
}
