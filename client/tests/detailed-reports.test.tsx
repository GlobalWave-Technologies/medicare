// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../src/api/client'
import { registersApi } from '../src/api/report-registers'
import { clinicalReportsApi } from '../src/api/clinical-reports'
import { encountersApi } from '../src/api/encounters'
import { admissionsApi } from '../src/api/admissions'
import { medicationsApi } from '../src/api/medications'
import { complaintsApi } from '../src/api/complaints'
import { AdmissionRegisterSection, PatientRegisterSection } from '../src/features/report-registers/RegisterSections'
import { ClinicalActivitySection } from '../src/features/clinical-reports/ClinicalActivitySection'
import { EncounterDetail } from '../src/features/records/EncounterDetail'
import { Records } from '../src/features/records/Records'
import { ComplaintNamePreview } from '../src/features/catalogs/ComplaintNamePreview'
import { suggestedComplaintName } from '../src/features/catalogs/complaint-name'
import { admissionRegister, clinicalActivity, emptyRegister, patientRegister } from './report-fixtures'
import { admission, catalogOptions, clinicalPage, complaintOptions, doctor, encounter, patient, reviewed } from './clinical-fixtures'
import { admissionPage } from './admission-fixtures'

// Phase 19I: the patient register, the admissions register, clinical activity, individual clinical
// exports, the complaint-name suggestion and the privacy guards of the detailed-report code.
let host: HTMLDivElement, root: Root, clicks: Array<{ href: string; download: string }> = []
const period = { from: '2026-10-07T00:00:00.000Z', to: '2026-11-06T00:00:00.000Z' }
const file = (name: string) => async () => ({ blob: new Blob(['file']), fileName: name })
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-05T09:30:00Z')); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
  vi.spyOn(registersApi, 'patientRegister').mockResolvedValue(patientRegister)
  vi.spyOn(registersApi, 'admissionRegister').mockResolvedValue(admissionRegister)
  vi.spyOn(registersApi, 'exportPatientRegister').mockImplementation(file('osagyefocare-patient-register-2026-10-07-to-2026-11-05.pdf'))
  vi.spyOn(registersApi, 'exportAdmissionRegister').mockImplementation(file('osagyefocare-patient-visits-2026-10-07-to-2026-11-05.csv'))
  vi.spyOn(clinicalReportsApi, 'activity').mockResolvedValue(clinicalActivity)
  vi.spyOn(clinicalReportsApi, 'exportActivity').mockImplementation(file('osagyefocare-clinical-activity-2026-10-07-to-2026-11-05.csv'))
  vi.spyOn(clinicalReportsApi, 'exportRecord').mockImplementation(file('osagyefocare-clinical-record-MR-1.pdf'))
  vi.spyOn(clinicalReportsApi, 'exportAdmission').mockImplementation(file('osagyefocare-clinical-visit-AD-1.pdf'))
  vi.spyOn(clinicalReportsApi, 'exportHistory').mockImplementation(file('osagyefocare-clinical-history-2026-08-08-to-2026-11-05.pdf'))
  vi.spyOn(encountersApi, 'list').mockResolvedValue(clinicalPage); vi.spyOn(encountersApi, 'history').mockResolvedValue(clinicalPage)
  vi.spyOn(encountersApi, 'medications').mockResolvedValue({ items: [], pagination: { ...clinicalPage.pagination, total: 0, totalPages: 0 } })
  vi.spyOn(admissionsApi, 'list').mockResolvedValue(admissionPage())
  vi.spyOn(medicationsApi, 'options').mockResolvedValue({ items: catalogOptions }); vi.spyOn(complaintsApi, 'options').mockResolvedValue({ items: complaintOptions })
  clicks = []
  vi.stubGlobal('URL', Object.assign(Object.create(URL), { createObjectURL: () => 'blob:file', revokeObjectURL: () => {} }))
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clicks.push({ href: this.getAttribute('href')!, download: this.download }) })
})
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
const tick = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(0) }) }
const render = async (node: ReactNode) => { await act(async () => root.render(node)); await tick() }
const button = (text: string) => Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((item) => item.textContent?.trim() === text)
const click = async (text: string) => { await act(async () => button(text)!.click()); await tick() }
async function fill(name: string, value: string) {
  await act(async () => {
    const input = document.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`)!
    Object.getOwnPropertyDescriptor(input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
}
const submit = async (label: string) => { await act(async () => { document.querySelector(`form[aria-label="${label}"]`)!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) }); await tick() }
const cells = () => Array.from(host.querySelectorAll('.register-table tbody tr')).map((row) => Array.from(row.children).map((cell) => cell.textContent))

describe('patient register', () => {
  it('lists every matching patient with the full patient number, sex, age and status, and the total', async () => {
    await render(<PatientRegisterSection period={period} />)
    expect(registersApi.patientRegister).toHaveBeenCalledWith({ ...period, page: 1, limit: 25 }, expect.any(AbortSignal))
    expect(host.querySelector('.register-count')?.textContent).toBe('2 patients match this period.')
    expect(cells()).toEqual([
      ['PT-AAAA1111-2222-4333-8444-555566667777', 'Ɛfua Synthetic Mensah', 'Female', '20 Oct 2026', '16 days', '21 Oct 2026', 'At infirmary'],
      ['PT-BBBB1111-2222-4333-8444-555566667777', 'Kofi Synthetic', 'Not recorded', 'Not recorded', 'Not recorded', '22 Oct 2026', 'Archived']])
    expect(host.querySelector('[role="region"][aria-label="Patient register table"]')?.getAttribute('tabindex')).toBe('0')
    expect(host.textContent).not.toMatch(/diagnos|complaint|medicine|note/i)
    // The full number may wrap only after a hyphen, and still reads (and copies) as one number.
    const number = host.querySelector('.register-table tbody .register-id')!
    expect(number.innerHTML).toBe('PT-<wbr>AAAA1111-<wbr>2222-<wbr>4333-<wbr>8444-<wbr>555566667777')
  })
  it('applies sex (including Not recorded), status and search filters, and downloads with the same filters', async () => {
    await render(<PatientRegisterSection period={period} />)
    await fill('registerSex', 'NOT_RECORDED'); await fill('registerStatus', 'NOT_ADMITTED'); await fill('registerSearch', '  Kofi  ')
    await submit('Patient register filters')
    expect(vi.mocked(registersApi.patientRegister).mock.calls.at(-1)![0]).toEqual({ ...period, sex: 'NOT_RECORDED', status: 'NOT_ADMITTED', search: 'Kofi', page: 1, limit: 25 })
    await click('Download PDF')
    expect(registersApi.exportPatientRegister).toHaveBeenCalledWith({ ...period, sex: 'NOT_RECORDED', status: 'NOT_ADMITTED', search: 'Kofi' }, 'pdf')
    expect(clicks).toEqual([{ href: 'blob:file', download: 'osagyefocare-patient-register-2026-10-07-to-2026-11-05.pdf' }])
    expect(host.querySelector('.report-export-status')?.textContent).toBe('osagyefocare-patient-register-2026-10-07-to-2026-11-05.pdf is ready in your downloads.')
  })
  it('shows "Preparing report…" and ignores a second click while a file is being made', async () => {
    let finish!: (value: { blob: Blob; fileName: string }) => void
    vi.mocked(registersApi.exportPatientRegister).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    await render(<PatientRegisterSection period={period} />)
    await click('Download CSV')
    expect(host.querySelector('.report-export-status')?.textContent).toBe('Preparing report…')
    expect(button('Preparing CSV…')!.disabled).toBe(true); expect(button('Download PDF')!.disabled).toBe(true)
    await act(async () => button('Download PDF')!.click())
    expect(registersApi.exportPatientRegister).toHaveBeenCalledTimes(1)
    await act(async () => finish({ blob: new Blob(['csv']), fileName: 'register.csv' })); await tick()
    expect(button('Download CSV')!.disabled).toBe(false)
  })
  it('explains a list too long for a PDF before asking, and a refused export with its numbers', async () => {
    vi.mocked(registersApi.patientRegister).mockResolvedValue({ ...patientRegister, total: 2400 })
    await render(<PatientRegisterSection period={period} />)
    expect(button('Download PDF')!.disabled).toBe(true); expect(button('Download CSV')!.disabled).toBe(false)
    expect(host.querySelector('.report-export-limit')?.textContent).toMatch(/PDF downloads hold up to 2,000 rows: this report has 2,400\.\s+Narrow the filters or use the other format\./)
    vi.mocked(registersApi.exportPatientRegister).mockRejectedValueOnce(new ApiError(422, 'raw', 'REPORT_TOO_LARGE', 'req-1', undefined, { rows: 6012, limit: 5000 }))
    await click('Download CSV')
    expect(host.querySelector('.report-error')?.textContent).toBe('This report has 6,012 rows, more than a CSV file can hold (5,000). Narrow the filters, for example choose a shorter period, then try again.')
  })
  it('says "The report could not be generated. Try again." with a support reference, never server detail', async () => {
    vi.mocked(registersApi.exportPatientRegister).mockRejectedValueOnce(new ApiError(500, 'PrismaClientKnownRequestError at /srv/app', 'INTERNAL_ERROR', 'req-500'))
    await render(<PatientRegisterSection period={period} />)
    await click('Download PDF')
    expect(host.querySelector('.report-error')?.textContent).toBe('The report could not be generated. Try again.Support reference: req-500')
    expect(host.textContent).not.toMatch(/Prisma|srv/)
  })
  it('says when nothing matches and offers no table', async () => {
    vi.mocked(registersApi.patientRegister).mockResolvedValue(emptyRegister())
    await render(<PatientRegisterSection period={period} />)
    expect(host.querySelector('.report-empty')?.textContent).toBe('No patients match this period and these filters.'); expect(host.querySelector('table')).toBeNull()
  })
})

describe('patient visit register', () => {
  it('lists each visit with exact duration, and counts visits and patients separately', async () => {
    await render(<AdmissionRegisterSection period={period} />)
    expect(registersApi.admissionRegister).toHaveBeenCalledWith({ ...period, basis: 'admitted', page: 1, limit: 25 }, expect.any(AbortSignal))
    expect(host.querySelector('.register-count')?.textContent).toBe('2 visits for 1 patient. In this period: 2 check-ins and 1 check-out; 9 patients currently at the infirmary.')
    expect(cells().map((row) => [row[0], row[4], row[7], row[8]])).toEqual([['AD-2026-00001', 'Ward B 2', '6 h 20 min', 'Completed'], ['AD-2026-00002', 'Ward B 2', '4 days 9 h so far', 'Active']])
    expect(cells()[0]![5]).toBe('22 Oct 2026, 08:00'); expect(cells()[1]![6]).toBe('—')
    expect(host.querySelector('.register-table')?.textContent).not.toMatch(/notes|diagnos|SyntheticDischargeNote/i)
  })
  it('switches between admitted, discharged and currently admitted, and sends room and search', async () => {
    await render(<AdmissionRegisterSection period={period} />)
    expect(document.querySelector('[name="registerStatus"]')).not.toBeNull()
    await fill('registerBasis', 'current'); await tick()
    expect(document.querySelector('[name="registerStatus"]')).toBeNull()
    await fill('registerRoom', 'Ward B'); await fill('registerSearch', 'AD-2026');     await submit('Patient visit register filters')
    expect(vi.mocked(registersApi.admissionRegister).mock.calls.at(-1)![0]).toEqual({ ...period, basis: 'current', room: 'Ward B', search: 'AD-2026', page: 1, limit: 25 })
    expect(host.querySelector('.report-hint')?.textContent).toBe('Active visits for patients at the infirmary now: the reporting period doesn’t apply to this list.')
    await click('Download CSV')
    expect(registersApi.exportAdmissionRegister).toHaveBeenCalledWith({ ...period, basis: 'current', room: 'Ward B', search: 'AD-2026' }, 'csv')
  })
})

describe('clinical activity (Medical Officers)', () => {
  it('lists finalized records with their summary, filters to the Medical Officer’s own, and offers a CSV only', async () => {
    await render(<ClinicalActivitySection period={period} />)
    expect(cells()).toEqual([['MR-AAAA1111-2222-4333-8444-555566667777 (1 amendment)', '2 Nov 2026, 10:00', 'Ɛfua Synthetic MensahPT-AAAA1111-2222-4333-8444-555566667777',
      'Female', '16 days', 'AD-2026-00002', 'Esi Synthetic', 'Fever; Coughs', 'Synthetic diagnosis', 'Paracetamol']])
    expect(button('Download PDF')).toBeUndefined(); expect(button('Download CSV')).toBeDefined()
    expect(host.textContent).toContain('No clinical notes.')
    await fill('activityClinician', 'mine'); await submit('Clinical activity filters')
    expect(vi.mocked(clinicalReportsApi.activity).mock.calls.at(-1)![0]).toEqual({ ...period, clinician: 'mine', page: 1, limit: 25 })
    await click('Download CSV')
    expect(clinicalReportsApi.exportActivity).toHaveBeenCalledWith({ ...period, clinician: 'mine' })
  })
})

describe('individual clinical exports', () => {
  it('offers Export PDF on a finalized record only, never on a draft', async () => {
    await render(<EncounterDetail user={doctor} id={encounter.id} initial={encounter} onBack={vi.fn()} onChanged={vi.fn()} />)
    expect(button('Export PDF')).toBeUndefined()
    await act(async () => root.unmount()); root = createRoot(host)
    await render(<EncounterDetail user={doctor} id={reviewed.id} initial={reviewed} onBack={vi.fn()} onChanged={vi.fn()} />)
    await click('Export PDF')
    expect(clinicalReportsApi.exportRecord).toHaveBeenCalledWith(reviewed.id)
    expect(clicks.at(-1)?.download).toBe('osagyefocare-clinical-record-MR-1.pdf')
  })
  it('explains that drafts are never exported if the server refuses one', async () => {
    vi.mocked(clinicalReportsApi.exportRecord).mockRejectedValueOnce(new ApiError(409, 'raw', 'RECORD_NOT_FINALIZED'))
    await render(<EncounterDetail user={doctor} id={reviewed.id} initial={reviewed} onBack={vi.fn()} onChanged={vi.fn()} />)
    await click('Export PDF')
    expect(host.querySelector('.clinical-export-error')?.textContent).toBe('Only finalized clinical records can be exported. Drafts are never exported.')
  })
  it('exports an admission’s report from its medical record', async () => {
    await render(<Records user={doctor} context={{ kind: 'admission', admission }} onBack={vi.fn()} onOpenPatient={vi.fn()} />)
    await click('Export patient visit report')
    expect(clinicalReportsApi.exportAdmission).toHaveBeenCalledWith(admission.id)
  })
  it('exports a patient’s clinical history for a chosen period, validating custom dates', async () => {
    await render(<Records user={doctor} context={{ kind: 'patient', patient }} onBack={vi.fn()} onOpenPatient={vi.fn()} />)
    await click('Export clinical history')
    const dialog = document.querySelector('[role="dialog"]')!
    expect(dialog.querySelector('h2')?.textContent).toBe('Export clinical history'); expect(dialog.textContent).toContain('Drafts are not included.')
    await click('Download PDF')
    expect(clinicalReportsApi.exportHistory).toHaveBeenCalledWith(patient.id, { from: '2026-08-08T00:00:00.000Z', to: '2026-11-06T00:00:00.000Z' })
    await fill('historyPeriod', 'custom'); await click('Download PDF')
    expect(dialog.querySelector('[role="alert"]')?.textContent).toBe('Choose a start date and an end date.')
    await fill('historyFrom', '2025-01-01'); await fill('historyTo', '2026-11-05'); await click('Download PDF')
    expect(dialog.querySelector('[role="alert"]')?.textContent).toBe('Choose a period of 366 days or fewer.')
    await fill('historyFrom', '2026-10-01'); await click('Download PDF')
    expect(vi.mocked(clinicalReportsApi.exportHistory).mock.calls.at(-1)).toEqual([patient.id, { from: '2026-10-01T00:00:00.000Z', to: '2026-11-06T00:00:00.000Z' }])
  })
})

describe('complaint names', () => {
  it.each([
    ['joint pain', 'Joint Pain'], ['  pain   in   the chest ', 'Pain in the Chest'], ['UTI symptoms', 'UTI Symptoms'], ['low pH', 'Low pH'],
    ['cold/running nose', 'Cold/Running Nose'], ['post-op pain', 'Post-Op Pain'], ['Fever', 'Fever'], ['fever 3 days', 'Fever 3 Days'], ['of mice and men', 'Of Mice and Men'],
  ])('suggests “%s” as “%s”, keeping abbreviations and capitals as typed', (typed, suggested) => {
    expect(suggestedComplaintName(typed)).toBe(suggested)
  })
  it('previews exactly what will be saved and applies the suggestion only when chosen', async () => {
    const use = vi.fn()
    await render(<ComplaintNamePreview id="preview" name="  joint   pain " onUse={use} />)
    expect(host.textContent).toContain('Will be saved as “joint pain”.')
    await click('Use “Joint Pain”'); expect(use).toHaveBeenCalledWith('Joint Pain')
    await render(<ComplaintNamePreview id="preview" name="Joint Pain" onUse={use} />)
    expect(button('Use “Joint Pain”')).toBeUndefined()
  })
})

describe('detailed report code', () => {
  const sources = (folder: string) => readdirSync(resolve(folder)).filter((name) => /\.tsx?$/.test(name)).map((name) => readFileSync(resolve(folder, name), 'utf8')).join('\n')
  it('keeps clinical content out of the operational registers and narrative notes out of clinical activity', () => {
    const registers = sources('src/features/report-registers') + readFileSync(resolve('src/api/report-registers.ts'), 'utf8')
    expect(registers).not.toMatch(/dischargeNotes|clinicalNotes|historySummary|treatmentPlan|\.diagnoses|\.complaints|\.medications|encountersApi|clinicalReportsApi/)
    const clinical = readFileSync(resolve('src/features/clinical-reports/ClinicalActivitySection.tsx'), 'utf8') + readFileSync(resolve('src/api/clinical-reports.ts'), 'utf8')
    expect(clinical).not.toMatch(/clinicalNotes|historySummary|treatmentPlan|dischargeNotes|instructions:/)
  })
  it('stores nothing in the browser, logs nothing and uses no timers', () => {
    const all = sources('src/features/report-registers') + sources('src/features/clinical-reports') + readFileSync(resolve('src/components/ui/useFileDownload.ts'), 'utf8')
      + readFileSync(resolve('src/api/report-registers.ts'), 'utf8') + readFileSync(resolve('src/api/clinical-reports.ts'), 'utf8')
    expect(all).not.toMatch(/localStorage|sessionStorage|indexedDB|console\.|setTimeout|setInterval|fetch\(|\bany\b/)
  })
  it('validates register responses and rejects unexpected shapes', async () => {
    vi.mocked(registersApi.patientRegister).mockRestore()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, data: { ...patientRegister, rows: [{ ...patientRegister.rows[0], status: 'DECEASED' }] } }),
      { status: 200, headers: { 'Content-Type': 'application/json' } })))
    await expect(registersApi.patientRegister({ ...period, page: 1, limit: 25 })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
    const fetcher = vi.mocked(fetch)
    expect(String(fetcher.mock.calls[0]![0])).toMatch(/\/reports\/patient-register\?from=2026-10-07T00%3A00%3A00.000Z&to=2026-11-06T00%3A00%3A00.000Z&page=1&limit=25$/)
  })
})
