// Shapes shared by several API resources.
export type Pagination = { page: number; limit: number; total: number; totalPages: number }
// Sex is included where staff identify an admitted patient (null: not recorded).
export type PatientSummary = { id: string; patientNumber: string; firstName: string; middleName: string | null; lastName: string; sex?: 'MALE' | 'FEMALE' | null }
export type StaffSummary = { id: string; staffNumber: string; firstName: string; lastName: string }
