import type { StaffRole } from '../../generated/prisma/client.js'
import { AppError } from '../errors/AppError.js'

export const permissions = [
  'DASHBOARD_VIEW_ADMIN', 'DASHBOARD_VIEW_RECORDS', 'DASHBOARD_VIEW_CLINICAL',
  'REPORT_OPERATIONAL_VIEW', 'REPORT_CLINICAL_EXPORT',
  'NOTIFICATION_READ_OWN', 'NOTIFICATION_MANAGE_OWN', 'NOTIFICATION_BROADCAST',
  'PATIENT_READ', 'PATIENT_CREATE', 'PATIENT_UPDATE', 'PATIENT_ARCHIVE',
  'ADMISSION_READ', 'ADMISSION_CREATE', 'ADMISSION_UPDATE', 'ADMISSION_DISCHARGE',
  'CLINICAL_RECORD_READ', 'CLINICAL_RECORD_CREATE', 'CLINICAL_RECORD_AMEND',
  'MEDICATION_CATALOG_READ', 'MEDICATION_CATALOG_ADD', 'MEDICATION_CATALOG_MANAGE',
  'COMPLAINT_CATALOG_READ', 'COMPLAINT_CATALOG_ADD', 'COMPLAINT_CATALOG_MANAGE',
] as const
export type Permission = typeof permissions[number]

// DOCTOR_IN_CHARGE is the stored code for the Medical Officer role.
// Admission (admit and change room) is shared by every role; only Medical Officers discharge,
// and only Medical Officers read or write clinical records. Appointments are no longer a workflow.
// The medication catalog is a list of names, not clinical data. Medical Officers prescribe from it
// and may add a missing medicine while prescribing; only Admin deactivates and reactivates entries.
// Neither grants access to anyone's prescriptions. The complaint catalog (Phase 19H) follows the
// same model: Medical Officers choose from it and may add a missing complaint while documenting;
// only Admin deactivates and reactivates; neither grants access to anyone's clinical records.
// Reports (Phase 19I): Admin and Records read the operational reports (management, patient register,
// admissions and discharges); only Medical Officers export clinical reports, from the clinical
// records they can already read. Administrators never gain clinical access through a report.
const rolePermissions: Record<StaffRole, readonly Permission[]> = {
  ADMIN: ['NOTIFICATION_READ_OWN', 'NOTIFICATION_MANAGE_OWN', 'NOTIFICATION_BROADCAST', 'PATIENT_READ', 'PATIENT_CREATE', 'PATIENT_UPDATE', 'PATIENT_ARCHIVE',
    'ADMISSION_READ', 'ADMISSION_CREATE', 'ADMISSION_UPDATE', 'DASHBOARD_VIEW_ADMIN', 'REPORT_OPERATIONAL_VIEW',
    'MEDICATION_CATALOG_READ', 'MEDICATION_CATALOG_ADD', 'MEDICATION_CATALOG_MANAGE',
    'COMPLAINT_CATALOG_READ', 'COMPLAINT_CATALOG_ADD', 'COMPLAINT_CATALOG_MANAGE'],
  RECORDS_OFFICER: ['NOTIFICATION_READ_OWN', 'NOTIFICATION_MANAGE_OWN', 'PATIENT_READ', 'PATIENT_CREATE', 'PATIENT_UPDATE', 'PATIENT_ARCHIVE',
    'ADMISSION_READ', 'ADMISSION_CREATE', 'ADMISSION_UPDATE', 'DASHBOARD_VIEW_RECORDS', 'REPORT_OPERATIONAL_VIEW'],
  DOCTOR_IN_CHARGE: ['NOTIFICATION_READ_OWN', 'NOTIFICATION_MANAGE_OWN', 'PATIENT_READ', 'PATIENT_CREATE',
    'ADMISSION_READ', 'ADMISSION_CREATE', 'ADMISSION_UPDATE', 'ADMISSION_DISCHARGE',
    'CLINICAL_RECORD_READ', 'CLINICAL_RECORD_CREATE', 'CLINICAL_RECORD_AMEND', 'REPORT_CLINICAL_EXPORT', 'DASHBOARD_VIEW_CLINICAL', 'MEDICATION_CATALOG_READ',
    'MEDICATION_CATALOG_ADD', 'COMPLAINT_CATALOG_READ', 'COMPLAINT_CATALOG_ADD'],
}

export function hasPermission(role: StaffRole, permission: Permission) {
  return rolePermissions[role].includes(permission)
}

export function assertPermission(role: StaffRole, permission: Permission) {
  if (!hasPermission(role, permission)) throw new AppError(403, 'FORBIDDEN', 'Permission denied')
}
