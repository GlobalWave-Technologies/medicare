import { ApiError, authErrorMessage } from '../../api/client'
import { complaintsApi } from '../../api/complaints'
import { medicationsApi } from '../../api/medications'

// The two name catalogs (medicines and complaints) behave the same way: Medical Officers choose from
// the active entries and may add a missing one while documenting; administrators also deactivate
// and reactivate. Only the wording and the API differ, so both are described here.
export type CatalogKind = 'medication' | 'complaint'
type Entry = { id: string; name: string; active: boolean; createdAt: string; updatedAt: string }
type Page = { items: Entry[]; pagination: { page: number; limit: number; total: number; totalPages: number } }
export type CatalogApi = {
  list: (query: { page?: number; limit?: number; status?: 'active' | 'inactive' | 'all'; search?: string }, signal?: AbortSignal) => Promise<Page>
  options: (signal?: AbortSignal) => Promise<{ items: { id: string; name: string }[] }>
  create: (name: string) => Promise<Entry>
  deactivate: (id: string) => Promise<Entry>
  reactivate: (id: string) => Promise<Entry>
}

export type CatalogCopy = {
  noun: string; nounPlural: string
  // The add dialog opened from a clinical record.
  addTitle: string; nameLabel: string; inputName: string; closeLabel: string; intro: string; helper: string; save: string; saving: string
  exists: string; inactive: string; forbidden: string; never: string
  // The administrator's page.
  pageTitle: string; pageIntro: string; addHeading: string; addButton: string; adding: string; placeholder: string; pageHelper: string
  searchLabel: string; listLabel: string; pagesLabel: string; loading: string; restricted: string
  added: (name: string) => string; deactivated: (name: string) => string; reactivated: (name: string) => string; confirm: string
  existsAdmin: string; inactiveAdmin: string; notFound: string; adminOnly: string; emptyList: string; noneInactive: string
}
export type CatalogKindConfig = { kind: CatalogKind; api: CatalogApi; copy: CatalogCopy; codes: { exists: string; inactive: string; notFound: string } }

export const catalogKinds: Record<CatalogKind, CatalogKindConfig> = {
  medication: {
    kind: 'medication',
    // Calls go through the API object each time (so they always use its current methods).
    api: { list: (query, signal) => medicationsApi.list(query, signal), options: (signal) => medicationsApi.options(signal), create: async (name) => (await medicationsApi.create(name)).medication,
      deactivate: async (id) => (await medicationsApi.deactivate(id)).medication, reactivate: async (id) => (await medicationsApi.reactivate(id)).medication },
    codes: { exists: 'MEDICATION_ALREADY_EXISTS', inactive: 'MEDICATION_EXISTS_INACTIVE', notFound: 'MEDICATION_NOT_FOUND' },
    copy: {
      noun: 'medicine', nounPlural: 'medicines',
      addTitle: 'Add medication to catalog', nameLabel: 'Medication name', inputName: 'catalog-medication-name', closeLabel: 'Close add medication dialog',
      intro: 'Add a medicine that is missing from the medication list. When saved, it is chosen for this order and every Medical Officer can prescribe it. Only an administrator can deactivate it later.',
      helper: 'Use the name staff should see when prescribing, for example “Amoxicillin capsule”. Strength, dose and directions go on the order. Names cannot be changed later.',
      save: 'Save medication', saving: 'Saving medication…',
      exists: 'This medication already exists in the catalog.', inactive: 'This medication already exists but is inactive. Contact an Administrator to reactivate it.',
      forbidden: 'Your account cannot add medicines to the catalog. Contact an Administrator.', never: 'Trying again is safe; a medicine is never added twice.',
      pageTitle: 'Medication list',
      pageIntro: 'Medical Officers choose from the active medicines when prescribing, and can add a missing medicine while prescribing. Only administrators deactivate or reactivate medicines. Deactivating a medicine hides it from new prescriptions; medicines already prescribed stay in every patient’s record.',
      addHeading: 'Add a medicine', addButton: 'Add medicine', adding: 'Adding…', placeholder: 'e.g. Amoxicillin capsule',
      pageHelper: 'Use the name staff should see when prescribing. Names cannot be changed later, and a name already in the list (in any capitals) cannot be added again.',
      searchLabel: 'Search medicines', listLabel: 'Medicines', pagesLabel: 'Medication list pages', loading: 'Loading the medication list…',
      restricted: 'The medication list is managed by administrators.',
      added: (name) => `${name} added. Medical Officers can now choose it when prescribing.`,
      deactivated: (name) => `${name} deactivated. It no longer appears when prescribing; past prescriptions keep it.`,
      reactivated: (name) => `${name} is active again and can be prescribed.`,
      confirm: 'will no longer appear when Medical Officers prescribe. Prescriptions that already include it stay unchanged in every patient’s record, and you can reactivate it at any time.',
      existsAdmin: 'This medicine is already in the list (names are matched ignoring capitals and spacing).',
      inactiveAdmin: 'This medicine is already in the list but inactive. Find it under Inactive and reactivate it.',
      notFound: 'This medicine could not be found. Refresh the list.', adminOnly: 'Only administrators can change the medication list.',
      emptyList: 'No medicines in the list yet.', noneInactive: 'No inactive medicines.',
    },
  },
  complaint: {
    kind: 'complaint',
    api: { list: (query, signal) => complaintsApi.list(query, signal), options: (signal) => complaintsApi.options(signal), create: async (name) => (await complaintsApi.create(name)).complaint,
      deactivate: async (id) => (await complaintsApi.deactivate(id)).complaint, reactivate: async (id) => (await complaintsApi.reactivate(id)).complaint },
    codes: { exists: 'COMPLAINT_ALREADY_EXISTS', inactive: 'COMPLAINT_EXISTS_INACTIVE', notFound: 'COMPLAINT_NOT_FOUND' },
    copy: {
      noun: 'complaint', nounPlural: 'complaints',
      addTitle: 'Add complaint to catalog', nameLabel: 'Complaint name', inputName: 'catalog-complaint-name', closeLabel: 'Close add complaint dialog',
      intro: 'Add a complaint that is missing from the complaint list. When saved, it is selected for this record and every Medical Officer can choose it. Only an administrator can deactivate it later.',
      helper: 'Use a short general name staff should see when recording complaints, for example “Joint Pain”. Details about this patient belong in the clinical notes. Names cannot be changed later.',
      save: 'Save complaint', saving: 'Saving complaint…',
      exists: 'This complaint already exists in the catalog.', inactive: 'This complaint already exists but is inactive. Contact an Administrator to reactivate it.',
      forbidden: 'Your account cannot add complaints to the catalog. Contact an Administrator.', never: 'Trying again is safe; a complaint is never added twice.',
      pageTitle: 'Complaint list',
      pageIntro: 'Medical Officers choose presenting complaints from the active entries when writing clinical records, and can add a missing complaint while doing so. Only administrators deactivate or reactivate complaints. Deactivating a complaint hides it from new records; records that already include it stay unchanged.',
      addHeading: 'Add a complaint', addButton: 'Add complaint', adding: 'Adding…', placeholder: 'e.g. Joint Pain',
      pageHelper: 'Use the name staff should see when recording complaints. Names cannot be changed later, and a name already in the list (in any capitals) cannot be added again.',
      searchLabel: 'Search complaints', listLabel: 'Complaints', pagesLabel: 'Complaint list pages', loading: 'Loading the complaint list…',
      restricted: 'The complaint list is managed by administrators.',
      added: (name) => `${name} added. Medical Officers can now choose it on clinical records.`,
      deactivated: (name) => `${name} deactivated. It no longer appears on new clinical records; existing records keep it.`,
      reactivated: (name) => `${name} is active again and can be chosen on clinical records.`,
      confirm: 'will no longer appear when Medical Officers record complaints. Clinical records that already include it stay unchanged, and you can reactivate it at any time.',
      existsAdmin: 'This complaint is already in the list (names are matched ignoring capitals and spacing).',
      inactiveAdmin: 'This complaint is already in the list but inactive. Find it under Inactive and reactivate it.',
      notFound: 'This complaint could not be found. Refresh the list.', adminOnly: 'Only administrators can change the complaint list.',
      emptyList: 'No complaints in the list yet.', noneInactive: 'No inactive complaints.',
    },
  },
}

export const unconfirmed = (error: unknown) => !(error instanceof ApiError) || error.status >= 500
// Messages on the administrator's page.
export function adminCatalogError(config: CatalogKindConfig, error: unknown) {
  if (error instanceof ApiError) {
    if (error.code === config.codes.exists) return config.copy.existsAdmin
    if (error.code === config.codes.inactive) return config.copy.inactiveAdmin
    if (error.code === config.codes.notFound) return config.copy.notFound
    if (error.code === 'VALIDATION_ERROR') return 'Enter a name of up to 200 characters on one line.'
    if (error.status === 403) return config.copy.adminOnly
  }
  return authErrorMessage(error)
}
// Messages in the add dialog opened from a clinical record.
export function addCatalogError(config: CatalogKindConfig, error: unknown) {
  if (error instanceof ApiError) {
    if (error.code === config.codes.exists) return config.copy.exists
    if (error.code === config.codes.inactive) return config.copy.inactive
    if (error.code === 'VALIDATION_ERROR') return 'Enter a name of up to 200 characters on one line.'
    if (error.code === 'FORBIDDEN') return config.copy.forbidden
    if (error.status < 500) return authErrorMessage(error)
  }
  // The outcome is unknown, but an entry is never added twice: trying again either adds it or
  // finds the entry that was added.
  return `${authErrorMessage(error)} ${config.copy.never}`
}
