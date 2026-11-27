import type { BackendRole } from '../../api/auth'
import { CatalogAdmin } from '../catalogs/CatalogAdmin'

// The complaint list Medical Officers choose presenting complaints from (Phase 19H). Administrators
// add complaints (Medical Officers can also add a missing one while writing a clinical record), and
// only administrators deactivate or reactivate them; nothing is deleted and past records never change.
export function ComplaintCatalog({ role }: { role: BackendRole }) {
  return <CatalogAdmin kind="complaint" role={role} />
}
