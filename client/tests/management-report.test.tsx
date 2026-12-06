// @vitest-environment jsdom
// Phase 19H: the decision-ready management report and its PDF and CSV downloads.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApiError } from '../src/api/client'
import { reportsApi, type ManagementReport } from '../src/api/reports'
import { Reports } from '../src/features/reports/Reports'
import { presetRange } from '../src/features/reports/report-time'
import { mockDetailedReports, admissionReport, patientReport } from './report-fixtures'

let host: HTMLDivElement, root: Root
const ranked = ['Fever', 'Headache', 'Coughs', 'General Body Pain', 'Abdominal Pain', 'Diarrhoea', 'Chills', 'Sore Throat', 'Earache', 'Wounds', 'Ulcer', 'Burns']
  .map((name, index) => ({ name, count: 20 - index, active: name !== 'Chills' }))
const total = ranked.reduce((sum, row) => sum + row.count, 0) + 3
const report: ManagementReport = {
  generatedAt: '2026-11-24T09:00:00.000Z', range: { from: '2026-11-01T00:00:00.000Z', to: '2026-11-25T00:00:00.000Z', bucket: 'day', timezone: 'UTC' },
  activity: { registrations: 14, admissions: 9, discharges: 6, clinicalRecords: 12, finalizedRecords: 10, draftRecords: 2, currentAdmissions: 5 },
  sex: { registrations: { male: 6, female: 7, notRecorded: 1 }, admissions: { male: 4, female: 4, notRecorded: 1 } },
  complaints: { ranked, freeText: 3, total, recordsWithComplaints: 11 },
  series: Array.from({ length: 24 }, (_, index) => ({ period: `2026-11-${String(index + 1).padStart(2, '0')}`, registrations: index % 2, admissions: index % 3 ? 0 : 1, discharges: index % 4 ? 0 : 1 })),
  empty: false,
}
const emptyReport: ManagementReport = { ...report, activity: { registrations: 0, admissions: 0, discharges: 0, clinicalRecords: 0, finalizedRecords: 0, draftRecords: 0, currentAdmissions: 2 },
  sex: { registrations: { male: 0, female: 0, notRecorded: 0 }, admissions: { male: 0, female: 0, notRecorded: 0 } },
  complaints: { ranked: [], freeText: 0, total: 0, recordsWithComplaints: 0 }, series: report.series.map((row) => ({ ...row, registrations: 0, admissions: 0, discharges: 0 })), empty: true }
let created: string[] = [], revoked: string[] = [], clicks: Array<{ href: string; download: string }> = []
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-24T09:30:00Z')); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
  vi.spyOn(reportsApi, 'patients').mockResolvedValue(patientReport); vi.spyOn(reportsApi, 'admissions').mockResolvedValue(admissionReport)
  mockDetailedReports()
  vi.spyOn(reportsApi, 'management').mockResolvedValue(report)
  vi.spyOn(reportsApi, 'exportManagement').mockImplementation(async (_query, format) => ({ blob: new Blob([format]), fileName: `osagyefocare-report-2026-11-01-to-2026-11-24.${format}` }))
  created = []; revoked = []; clicks = []
  vi.stubGlobal('URL', Object.assign(Object.create(URL), { createObjectURL: () => { const url = `blob:report-${created.length}`; created.push(url); return url }, revokeObjectURL: (url: string) => { revoked.push(url) } }))
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clicks.push({ href: this.getAttribute('href')!, download: this.download }) })
})
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
const tick = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(0) }) }
const button = (text: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((item) => item.textContent?.trim() === text)
async function open(role: 'ADMIN' | 'RECORDS_OFFICER' = 'ADMIN') {
  await act(async () => root.render(<Reports role={role} />)); await tick()
  await act(async () => host.querySelector<HTMLButtonElement>('#report-tab-management')!.click()); await tick()
}
const rows = (heading: string) => {
  const section = Array.from(host.querySelectorAll('.report-section')).find((item) => item.querySelector('h2')?.textContent === heading)!
  return Array.from(section.querySelectorAll('tbody tr, tfoot tr')).map((row) => Array.from(row.children).map((cell) => cell.textContent))
}

it.each(['ADMIN', 'RECORDS_OFFICER'] as const)('gives %s a Management report tab with the period choices, including This month', async (role) => {
  await open(role)
  expect(host.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe('Management report')
  expect(Array.from(host.querySelectorAll<HTMLOptionElement>('[name="reportPeriod"] option')).map((option) => option.textContent))
    .toEqual(['Last 7 days', 'Last 30 days', 'This month', 'Last 90 days', 'Custom dates'])
  expect(reportsApi.management).toHaveBeenCalledWith({ from: '2026-10-26T00:00:00.000Z', to: '2026-11-25T00:00:00.000Z', bucket: 'day' }, expect.any(AbortSignal))
  expect(presetRange('month', Date.parse('2026-11-24T09:30:00Z'))).toEqual({ from: '2026-11-01T00:00:00.000Z', to: '2026-11-25T00:00:00.000Z' })
})

it('summarises the period: activity, sex distribution with shares, ranked complaints and the trend', async () => {
  await open()
  const cards = Array.from(host.querySelectorAll('.kpi-card')).map((card) => [card.querySelector('h3')?.textContent, card.querySelector('.kpi-value')?.textContent])
  expect(cards).toEqual([['Patients registered', '14'], ['Check-ins', '9'], ['Check-outs', '6'], ['Clinical records written', '12'], ['Currently at Infirmary', '5']])
  expect(rows('Patient sex')).toEqual([['Male', '6', '42.9%', '4', '44.4%'], ['Female', '7', '50.0%', '4', '44.4%'], ['Not recorded', '1', '7.1%', '1', '11.1%'], ['Total', '14', '100.0%', '9', '100.0%']])
  const complaints = rows('Most common complaints')
  expect(complaints).toHaveLength(13)
  expect(complaints[0]).toEqual(['1', 'Fever', '20', `${(Math.round(20 / total * 1000) / 10).toFixed(1)}%`])
  expect(complaints[6]![1]).toBe('Chills (no longer offered)')
  expect(complaints[10]!.slice(1, 3)).toEqual(['Other listed complaints (2)', String(10 + 9)])
  expect(complaints[11]!.slice(1, 3)).toEqual(['Recorded as free text before the complaint list', '3'])
  expect(complaints[12]!.slice(1, 4)).toEqual(['Total complaints recorded', String(total), '100.0%'])
  expect(host.textContent).toContain('no diagnosis is inferred from them')
  // Tables are labelled for screen readers; the chart has its own text summary and data table.
  expect(Array.from(host.querySelectorAll('.report-table caption')).map((caption) => caption.textContent)).toEqual([
    expect.stringMatching(/^Patient sex: patients registered and visits checked in during /), expect.stringMatching(/^Most common complaints in /)])
  const trend = host.querySelector('section[aria-labelledby="management-trend"]')!
  expect(trend.querySelector('figure, [role="img"], table')).not.toBeNull()
  // How each figure is counted is shown with the report (Phase 19I).
  expect(Array.from(host.querySelectorAll('.report-definitions dt')).map((term) => term.textContent)).toEqual(['Patients registered', 'Check-ins', 'Check-outs',
    'Clinical records written', 'Currently at Infirmary', 'Patient sex', 'Most common complaints'])
  // On a narrow phone a table scrolls inside its own box, which the keyboard can reach and which is named.
  expect(Array.from(host.querySelectorAll('.report-table-wrap')).map((wrap) => [wrap.getAttribute('role'), wrap.getAttribute('aria-label'), wrap.getAttribute('tabindex')]))
    .toEqual([['region', 'Patient sex table', '0'], ['region', 'Most common complaints table', '0']])
  // Headings never skip a level: the download panel is a section heading like the report's sections.
  expect(Array.from(host.querySelectorAll('#report-panel h2, #report-panel h3')).slice(0, 3).map((heading) => `${heading.tagName} ${heading.textContent}`))
    .toEqual(['H2 Download this report', 'H2 Patient activity', 'H3 Patients registered'])
})

it('downloads the PDF and CSV for the period on screen, one at a time, with a preparing state', async () => {
  let finish!: (value: { blob: Blob; fileName: string }) => void
  vi.mocked(reportsApi.exportManagement).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
  await open()
  const pdf = button('Download PDF')!, csv = button('Download CSV')!
  await act(async () => { pdf.click(); pdf.click(); csv.click() }); await tick()
  expect(reportsApi.exportManagement).toHaveBeenCalledOnce()
  expect(reportsApi.exportManagement).toHaveBeenCalledWith({ from: '2026-10-26T00:00:00.000Z', to: '2026-11-25T00:00:00.000Z', bucket: 'day' }, 'pdf')
  expect([pdf.disabled, csv.disabled, pdf.textContent]).toEqual([true, true, 'Preparing PDF…'])
  expect(host.querySelector('.report-export-status')?.textContent).toBe('Preparing report…')
  await act(async () => finish({ blob: new Blob(['pdf']), fileName: 'osagyefocare-report-2026-10-26-to-2026-11-24.pdf' })); await tick()
  expect(clicks).toEqual([{ href: 'blob:report-0', download: 'osagyefocare-report-2026-10-26-to-2026-11-24.pdf' }])
  expect(host.querySelector('.report-export-status')?.textContent).toBe('osagyefocare-report-2026-10-26-to-2026-11-24.pdf is ready in your downloads.')
  await act(async () => button('Download CSV')!.click()); await tick()
  expect(reportsApi.exportManagement).toHaveBeenLastCalledWith(expect.any(Object), 'csv')
  expect(clicks.at(-1)).toEqual({ href: 'blob:report-1', download: 'osagyefocare-report-2026-11-01-to-2026-11-24.csv' })
  // Each file's memory is released when the next is made, and the last one when the page is left.
  expect(revoked).toEqual(['blob:report-0'])
  await act(async () => root.render(<></>)); expect(revoked).toEqual(['blob:report-0', 'blob:report-1'])
  expect(document.querySelectorAll('a[download]')).toHaveLength(0)
})

it.each([
  ['a server failure', new ApiError(500, 'stack detail', 'INTERNAL_ERROR', 'req-export'), 'The report could not be generated. Try again.Support reference: req-export'],
  ['a network failure', new TypeError('Failed to fetch'), 'The report could not be generated. Try again.'],
  ['a refusal', new ApiError(403, 'Permission denied', 'FORBIDDEN'), 'You don’t have access to this report.'],
])('explains %s without technical detail, and the download can be tried again', async (_label, failure, message) => {
  vi.mocked(reportsApi.exportManagement).mockRejectedValueOnce(failure)
  await open(); await act(async () => button('Download PDF')!.click()); await tick()
  expect(host.querySelector('.report-export [role="alert"]')?.textContent).toBe(message)
  expect(host.textContent).not.toMatch(/stack detail|Failed to fetch/)
  expect(button('Download PDF')!.disabled).toBe(false)
  await act(async () => button('Download PDF')!.click()); await tick()
  expect(host.querySelector('.report-export [role="alert"]')).toBeNull(); expect(clicks).toHaveLength(1)
})

it('says when nothing was recorded, and still offers a meaningful empty-period download', async () => {
  vi.mocked(reportsApi.management).mockResolvedValue(emptyReport)
  await open()
  expect(host.querySelector('.report-empty-period[role="status"]')?.textContent).toBe('No activity was recorded for this reporting period.')
  expect(host.textContent).toContain('No complaints were recorded on clinical records in this period.')
  expect(host.textContent).toContain('No patient visits were checked in or out during this period.')
  expect(host.querySelector('.report-export p')?.textContent).toContain('(with a note that no activity was recorded)')
  expect(button('Download CSV')!.disabled).toBe(false)
})

it('validates the server response before showing it', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ success: true, data: { ...report, complaints: { ...report.complaints, ranked: [{ name: 'Fever', count: -1, active: true }] } } }), { status: 200 }))
  vi.mocked(reportsApi.management).mockRestore()
  await open()
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('the server response was incomplete')
})

it('keeps exports aggregate-only and lays them out for phones with theme tokens', () => {
  const view = readFileSync(resolve('src/features/reports/ManagementReportView.tsx'), 'utf8'), css = readFileSync(resolve('src/features/reports/reports.css'), 'utf8')
  expect(view).not.toMatch(/patientNumber|firstName|lastName|encounter|\.diagnoses|clinicalNotes|localStorage/)
  const block = css.slice(css.indexOf('/* Management report'))
  expect(block).toContain('@media (max-width: 600px)'); expect(block).toContain('.report-export-actions .button { flex: 1 1 100%; }')
  expect(block).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i)
})
