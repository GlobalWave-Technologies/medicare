import type { BackendRole } from '../../api/auth'
import { CatalogAdmin } from '../catalogs/CatalogAdmin'

// The medication list Medical Officers prescribe from. Administrators add medicines (Medical Officers
// can also add a missing one while prescribing), and only administrators deactivate ones no longer
// used or reactivate them; nothing is deleted, and past prescriptions are never affected.
export function MedicationCatalog({ role }: { role: BackendRole }) {
  return <CatalogAdmin kind="medication" role={role} />
}
