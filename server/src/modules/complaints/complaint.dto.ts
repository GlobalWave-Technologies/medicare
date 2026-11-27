export type ComplaintRow = { id: string; name: string; active: boolean; createdAt: Date; updatedAt: Date }

// Catalog entries are names only: no patient, record or usage data is ever attached.
export function toComplaint(value: ComplaintRow) {
  return { id: value.id, name: value.name, active: value.active, createdAt: value.createdAt.toISOString(), updatedAt: value.updatedAt.toISOString() }
}
export const toComplaintOption = (value: Pick<ComplaintRow, 'id' | 'name'>) => ({ id: value.id, name: value.name })
