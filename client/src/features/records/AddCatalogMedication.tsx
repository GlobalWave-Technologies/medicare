import type { MedicationOption } from '../../api/medications'
import { CatalogAddDialog } from '../catalogs/CatalogAddDialog'
import { catalogKinds } from '../catalogs/catalog-kinds'

export const MEDICATION_EXISTS = catalogKinds.medication.copy.exists
export const MEDICATION_INACTIVE = catalogKinds.medication.copy.inactive

type Props = { initialName: string; onClose: () => void; onChosen: (option: MedicationOption, added: boolean) => void }
// Adds a medicine that is missing from the catalog while a Medical Officer is prescribing (Phase 19F),
// using the dialog shared with the complaint catalog.
export function AddCatalogMedication(props: Props) {
  return <CatalogAddDialog kind="medication" {...props} />
}
