import { vi } from 'vitest'
import { registersApi } from '../src/api/report-registers'
import { clinicalReportsApi } from '../src/api/clinical-reports'
import type { BackendRole } from '../src/api/auth'
import type { AdmissionSummary } from '../src/api/admissions'
import type { AdminDashboard, Dashboard, DoctorDashboard, RecordsDashboard } from '../src/api/dashboard'
import type { AdmissionReport, PatientReport, ReportBucket } from '../src/api/reports'
import type { AdmissionRegister, PatientRegister } from '../src/api/report-registers'
import type { ClinicalActivity } from '../src/api/clinical-reports'

export const generatedAt = '2026-11-05T09:30:00.000Z'
export const range = (from: string, to: string, bucket: ReportBucket = 'day') => ({ from, to, bucket, timezone: 'UTC' as const })
export const today = range('2026-11-05T00:00:00.000Z', '2026-11-06T00:00:00.000Z')
export const last30 = range('2026-10-07T00:00:00.000Z', '2026-11-06T00:00:00.000Z')

export const last7 = range('2026-10-30T00:00:00.000Z', '2026-11-06T00:00:00.000Z')
// Seven UTC days ending today (5 Nov), as the server returns them for the default chart.
export const week = Array.from({ length: 7 }, (_, index) => ({ period: new Date(Date.UTC(2026, 9, 30) + index * 86400000).toISOString().slice(0, 10),
  admissions: [2, 0, 3, 1, 4, 2, 5][index]!, discharges: [1, 1, 0, 2, 3, 1, 2][index]! }))
const activity = { admissions: 17, discharges: 10, series: week }, todays = { admissions: 5, discharges: 2 }
export const adminDashboard: AdminDashboard = {
  role: 'ADMIN', generatedAt, range: last7, today: todays, activity, complaints: { ranked: [{ name: 'Fever', count: 6, active: true }, { name: 'Headache', count: 3, active: true }], freeText: 1, total: 10, recordsWithComplaints: 7 },
  snapshot: { currentAdmissions: 9, unreadNotifications: 3, activePatients: 128, archivedPatients: 6, staffActiveNow: 4, staffSignedInToday: 7 },
}
export const recordsDashboard: RecordsDashboard = {
  role: 'RECORDS_OFFICER', generatedAt, range: last7, today: todays, activity, complaints: { ranked: [{ name: 'Fever', count: 6, active: true }, { name: 'Headache', count: 3, active: true }], freeText: 1, total: 10, recordsWithComplaints: 7 },
  snapshot: { currentAdmissions: 9, unreadNotifications: 1, activePatients: 128, archivedPatients: 6 },
}
export const doctorDashboard: DoctorDashboard = {
  role: 'DOCTOR_IN_CHARGE', generatedAt, range: last7, today: todays, activity, complaints: { ranked: [{ name: 'Fever', count: 6, active: true }, { name: 'Headache', count: 3, active: true }], freeText: 1, total: 10, recordsWithComplaints: 7 },
  snapshot: { currentAdmissions: 9, unreadNotifications: 0, currentAuthoredDrafts: 3 },
}
export const emptyActivity = { admissions: 0, discharges: 0, series: week.map((point) => ({ ...point, admissions: 0, discharges: 0 })) }
export const dashboardFor = (role: BackendRole): Dashboard => role === 'ADMIN' ? adminDashboard : role === 'RECORDS_OFFICER' ? recordsDashboard : doctorDashboard

// A short list of stays for the overview's recent admissions and discharges.
const staff = { id: 'staff-1', staffNumber: 'STF-A1', firstName: 'Synthetic', lastName: 'Officer' }
export const recentStay = (status: 'ADMITTED' | 'DISCHARGED', index = 1): AdmissionSummary => ({
  id: `stay-${status}-${index}`, admissionNumber: `AD-00000${index}`, status, roomNumber: `Ward A - Bed ${index}`,
  admittedAt: '2026-11-04T08:00:00.000Z', dischargedAt: status === 'DISCHARGED' ? '2026-11-05T08:00:00.000Z' : null,
  patient: { id: `patient-${index}`, patientNumber: `PT-RECENT-${index}`, firstName: 'Recent', middleName: null, lastName: `Patient ${index}` },
  admittedBy: staff, dischargedBy: status === 'DISCHARGED' ? staff : null,
})
export const recentPage = (status: 'ADMITTED' | 'DISCHARGED') => ({ items: [recentStay(status)], pagination: { page: 1, limit: 5, total: 1, totalPages: 1 } })

const days = (count: number, start = Date.UTC(2026, 9, 7)) => Array.from({ length: count }, (_, index) => new Date(start + index * 86400000).toISOString().slice(0, 10))
const registrations = days(30).map((period, index) => ({ period, registrations: [0, 2, 1, 0, 3][index % 5]! }))
export const patientReport: PatientReport = {
  generatedAt, range: last30, snapshot: { activePatients: 128, archivedPatients: 6 },
  summary: { registrationsInRange: registrations.reduce((total, row) => total + row.registrations, 0) }, series: registrations,
}
const stays = days(30).map((period, index) => ({ period, admissions: [1, 0, 2][index % 3]!, discharges: [0, 1, 1][index % 3]! }))
export const admissionReport: AdmissionReport = {
  generatedAt, range: last30, snapshot: { currentAdmissions: 9 }, series: stays,
  summary: { admissionsInRange: stays.reduce((total, row) => total + row.admissions, 0), dischargesInRange: stays.reduce((total, row) => total + row.discharges, 0) },
}
export const emptyPatientReport: PatientReport = { ...patientReport, summary: { registrationsInRange: 0 }, series: registrations.map((row) => ({ ...row, registrations: 0 })) }
export const emptyAdmissionReport: AdmissionReport = { ...admissionReport, summary: { admissionsInRange: 0, dischargesInRange: 0 }, series: stays.map((row) => ({ ...row, admissions: 0, discharges: 0 })) }

// Detailed reports (Phase 19I): a patient register, an admissions register and clinical activity, with
// synthetic people only. `registerMocks` gives every report test the same quiet defaults.
export const patientRegister: PatientRegister = { generatedAt, range: last30, exportLimits: { csv: 5000, pdf: 2000 }, total: 2,
  pagination: { page: 1, limit: 25, total: 2, totalPages: 1 }, rows: [
    { patientNumber: 'PT-AAAA1111-2222-4333-8444-555566667777', name: 'Ɛfua Synthetic Mensah', sex: 'FEMALE', dateOfBirth: '2026-10-20', age: '16 days', registeredAt: '2026-10-21T09:00:00.000Z', status: 'ADMITTED' },
    { patientNumber: 'PT-BBBB1111-2222-4333-8444-555566667777', name: 'Kofi Synthetic', sex: null, dateOfBirth: null, age: 'Not recorded', registeredAt: '2026-10-22T09:00:00.000Z', status: 'ARCHIVED' },
  ] }
export const admissionRegister: AdmissionRegister = { generatedAt, range: last30, exportLimits: { csv: 5000, pdf: 2000 }, total: 2, patients: 1,
  summary: { admittedInPeriod: 2, dischargedInPeriod: 1, currentlyAdmitted: 9 }, pagination: { page: 1, limit: 25, total: 2, totalPages: 1 }, rows: [
    { admissionNumber: 'AD-2026-00001', patientNumber: 'PT-AAAA1111-2222-4333-8444-555566667777', name: 'Ɛfua Synthetic Mensah', sex: 'FEMALE', room: 'Ward B 2',
      admittedAt: '2026-10-22T08:00:00.000Z', dischargedAt: '2026-10-22T14:20:00.000Z', status: 'DISCHARGED', lengthOfStay: { minutes: 380, hours: 6.3, text: '6 h 20 min', ongoing: false } },
    { admissionNumber: 'AD-2026-00002', patientNumber: 'PT-AAAA1111-2222-4333-8444-555566667777', name: 'Ɛfua Synthetic Mensah', sex: 'FEMALE', room: 'Ward B 2',
      admittedAt: '2026-11-01T09:00:00.000Z', dischargedAt: null, status: 'ADMITTED', lengthOfStay: { minutes: 6330, hours: 105.5, text: '4 days 9 h', ongoing: true } },
  ] }
export const clinicalActivity: ClinicalActivity = { generatedAt, range: last30, exportLimits: { csv: 2000 }, total: 1,
  pagination: { page: 1, limit: 25, total: 1, totalPages: 1 }, rows: [
    { reference: 'MR-AAAA1111-2222-4333-8444-555566667777', occurredAt: '2026-11-02T10:00:00.000Z', finalizedAt: '2026-11-02T11:00:00.000Z',
      patientNumber: 'PT-AAAA1111-2222-4333-8444-555566667777', patientName: 'Ɛfua Synthetic Mensah', sex: 'FEMALE', age: '16 days', admissionNumber: 'AD-2026-00002',
      clinician: 'Esi Synthetic', complaints: ['Fever', 'Coughs'], diagnoses: ['Synthetic diagnosis'], medicines: ['Paracetamol'], amendments: 1 },
  ] }
export const emptyRegister = (): PatientRegister => ({ ...patientRegister, total: 0, rows: [], pagination: { page: 1, limit: 25, total: 0, totalPages: 0 } })
export const emptyAdmissions = (): AdmissionRegister => ({ ...admissionRegister, total: 0, patients: 0, rows: [], pagination: { page: 1, limit: 25, total: 0, totalPages: 0 } })

// Quiet defaults for the detailed reports, so tests of other reports never reach the network.
export function mockDetailedReports() {
  vi.spyOn(registersApi, 'patientRegister').mockResolvedValue(patientRegister)
  vi.spyOn(registersApi, 'admissionRegister').mockResolvedValue(admissionRegister)
  vi.spyOn(clinicalReportsApi, 'activity').mockResolvedValue(clinicalActivity)
}
