import type { BackendRole } from '../../api/auth'
import type { AdmissionStatus } from '../../api/admissions'
import { ApiError, authErrorMessage } from '../../api/client'
import { localInputToISO } from '../../lib/time'

// Mirrors the server: every role admits patients and changes rooms; only Medical Officers
// (DOCTOR_IN_CHARGE) discharge and open medical records.
export const canDischarge = (role: BackendRole) => role === 'DOCTOR_IN_CHARGE'
export const canOpenMedicalRecord = (role: BackendRole) => role === 'DOCTOR_IN_CHARGE'
export const admissionStatusLabels: Record<AdmissionStatus, string> = { ADMITTED: 'Active visit', DISCHARGED: 'Completed' }
export const ROOM_LIMIT = 100, NOTE_LIMIT = 500, DISCHARGE_NOTE_LIMIT = 5000

const printable = (value: string, multiline: boolean) => [...value].every((character) => {
  const code = character.codePointAt(0)!
  return (multiline && [9, 10, 13].includes(code)) || (code >= 32 && (code < 127 || code > 159))
})
export function roomProblem(value: string) {
  const room = value.trim()
  if (!room) return 'Enter the room, for example Room 4 or Ward A – Bed 6.'
  if (room.length > ROOM_LIMIT) return `The room allows up to ${ROOM_LIMIT} characters.`
  if (!printable(room, false)) return 'Remove unsupported characters from the room.'
  return null
}
export function textProblem(value: string, label: string, limit: number, multiline: boolean) {
  if (value.trim().length > limit) return `The ${label} allows up to ${limit.toLocaleString()} characters.`
  if (!printable(value, multiline)) return `Remove unsupported characters from the ${label}.`
  return null
}
// A datetime-local value that exists in the local zone and is not in the future (one minute's grace).
export function timeProblem(value: string, label: string, now = Date.now()) {
  const instant = localInputToISO(value)
  if (!instant) return `Enter a valid ${label}. Some times do not exist when clocks change.`
  if (Date.parse(instant) > now + 60000) return `The ${label} cannot be in the future.`
  return null
}

const errors: Record<string, string> = {
  PATIENT_ALREADY_ADMITTED: 'This patient already has an active visit.',
  PATIENT_ARCHIVED: 'This patient record is archived. Reactivate it before checking in the patient.',
  PATIENT_NOT_FOUND: 'Patient not found.',
  PATIENT_CURRENTLY_ADMITTED: 'Check the patient out before archiving the record.',
  ADMISSION_NOT_FOUND: 'Patient visit not found.',
  ADMISSION_DISCHARGED: 'This visit is already complete. Refresh to see the latest status.',
  ADMISSION_ALREADY_DISCHARGED: 'This visit is already complete. Refresh to see the latest status.',
  ADMISSION_NOT_CURRENT: 'This visit is complete. Clinical records can only be opened during an active visit.',
  ADMISSION_HAS_DRAFT_RECORDS: 'This visit has an unfinished clinical record. Finalize or complete the draft record before checking out the patient.',
  ADMISSION_OVERLAPS_PREVIOUS: 'The check-in time must be after the patient’s previous check-out.',
  INVALID_ADMISSION_TIME: 'The check-in time cannot be in the future.',
  INVALID_DISCHARGE_TIME: 'The check-out time must be after check-in and the latest room change, and cannot be in the future.',
  ROOM_UNCHANGED: 'The patient is already in this room.',
  ADMISSION_NUMBER_CONFLICT: 'The visit number could not be assigned. Please try again.',
  VALIDATION_ERROR: 'Check the details and try again.',
}
export function admissionError(error: unknown) {
  if (typeof error === 'string') return error
  if (error instanceof ApiError) {
    if (error.code && errors[error.code]) return errors[error.code]!
    if (error.status === 401) return 'Your session has expired. Sign in again.'
    if (error.status === 403) return 'You do not have permission to manage this patient visit.'
    if (error.status === 404) return 'Patient visit not found.'
  }
  return authErrorMessage(error)
}
// Admission carries an idempotency key; a repeated room change is refused as unchanged; a
// discharge can only happen once. Each message says what is safe to do next.
export const unconfirmed = {
  admit: 'The check-in could not be confirmed. Select Save check-in again without changing anything; the patient will not be checked in twice.',
  room: 'The room change could not be confirmed. Close this and refresh the patient record to check the current room before trying again.',
  discharge: 'The check-out could not be confirmed. Close this and refresh the patient record to check its status. A patient cannot be checked out twice.',
}
export type AdmissionMutation = keyof typeof unconfirmed
export const isUnconfirmed = (error: unknown) => typeof error !== 'string' && (!(error instanceof ApiError) || error.status >= 500)
