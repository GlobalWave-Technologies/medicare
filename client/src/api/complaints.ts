import { mutation, request } from './client'
import type { Pagination } from './common'

// The complaint catalog: complaint names only. Complaints on clinical records are part of the records.
export type CatalogComplaint = { id: string; name: string; active: boolean; createdAt: string; updatedAt: string }
export type ComplaintOption = { id: string; name: string }
export type ComplaintStatus = 'active' | 'inactive' | 'all'
export type ComplaintQuery = { page?: number; limit?: number; status?: ComplaintStatus; search?: string }
export type ComplaintPage = { items: CatalogComplaint[]; pagination: Pagination }
type Result = { complaint: CatalogComplaint }
const path = (id: string) => `/complaints/${encodeURIComponent(id)}`

export const complaintsApi = {
  list(query: ComplaintQuery = {}, signal?: AbortSignal) {
    const params = new URLSearchParams({ page: String(query.page ?? 1), limit: String(query.limit ?? 20), status: query.status ?? 'active' })
    if (query.search?.trim()) params.set('search', query.search.trim())
    return request<ComplaintPage>(`/complaints?${params}`, { signal })
  },
  // Every active complaint, loaded once when the clinical form opens.
  options: (signal?: AbortSignal) => request<{ items: ComplaintOption[] }>('/complaints/options', { signal }),
  create: (name: string) => mutation<Result>('/complaints', { method: 'POST', body: JSON.stringify({ name }) }),
  deactivate: (id: string) => mutation<Result>(`${path(id)}/deactivate`, { method: 'POST', body: '{}' }),
  reactivate: (id: string) => mutation<Result>(`${path(id)}/reactivate`, { method: 'POST', body: '{}' }),
}
