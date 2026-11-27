import type { BackendRole } from '../../api/auth'
import type { CatalogStatus } from '../../api/medications'

// Catalog management (the Medication and Complaint Catalog pages, deactivating and reactivating) is
// Admin-only; they list names and never show clinical records. Medical Officers may also add a
// missing medicine or complaint, from the clinical record only. The server enforces both.
export const canManageCatalog = (role: BackendRole) => role === 'ADMIN'
export const canAddToCatalog = (role: BackendRole) => role === 'ADMIN' || role === 'DOCTOR_IN_CHARGE'
// Names compare as the server compares them: spacing tidied, capitals ignored.
export const tidyMedicineName = (name: string) => name.replace(/\s+/g, ' ').trim()
export const sameMedicineName = (a: string, b: string) => tidyMedicineName(a).toLowerCase() === tidyMedicineName(b).toLowerCase()
export const catalogStatuses: [CatalogStatus, string][] = [['active', 'Active'], ['inactive', 'Inactive'], ['all', 'All']]
export const nameProblem = (name: string, noun = 'medicine') => !name.trim() ? `Enter the ${noun} name.` : tidyMedicineName(name).length > 200 ? 'Use up to 200 characters.'
  : Array.from(name).some((character) => { const code = character.codePointAt(0)!; return code < 32 && code !== 9 || (code >= 127 && code <= 159) }) ? 'Use a single line without special control characters.' : null
