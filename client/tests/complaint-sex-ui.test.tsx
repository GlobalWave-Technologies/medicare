// @vitest-environment jsdom
// Phase 19H: complaints chosen from the complaint catalog (several per record, a missing one added
// without leaving the record), the administrator's Complaint Catalog, and patient sex.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApiError } from '../src/api/client'
import { complaintsApi, type CatalogComplaint } from '../src/api/complaints'
import { encountersApi } from '../src/api/encounters'
import { medicationsApi } from '../src/api/medications'
import { patientsApi } from '../src/api/patients'
import { allowedView, navItemsByRole, viewLabels } from '../src/app/navigation'
import { ComplaintCatalog } from '../src/features/complaints/ComplaintCatalog'
import { PatientDetail } from '../src/features/patients/PatientDetail'
import { PatientModal } from '../src/features/patients/PatientModal'
import { ComplaintPicker, type SelectedComplaint } from '../src/features/records/ComplaintPicker'
import { EncounterForm } from '../src/features/records/EncounterForm'
import { patient as basePatient, user } from './admission-fixtures'
import { admission, catalogOptions, complaintOptions, doctor, encounter, patient } from './clinical-fixtures'

let root: Root, host: HTMLDivElement
const joint: CatalogComplaint = { id: 'complaint-joint', name: 'Joint Pain', active: true, createdAt: '2026-11-24T09:00:00Z', updatedAt: '2026-11-24T09:00:00Z' }
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-24T12:00:00Z')); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
  vi.spyOn(medicationsApi, 'options').mockResolvedValue({ items: catalogOptions })
  vi.spyOn(complaintsApi, 'options').mockResolvedValue({ items: complaintOptions })
  vi.spyOn(complaintsApi, 'create').mockResolvedValue({ complaint: joint })
  vi.spyOn(encountersApi, 'create').mockResolvedValue({ encounter }); vi.spyOn(encountersApi, 'updateDraft').mockResolvedValue({ encounter })
  vi.spyOn(window, 'confirm').mockReturnValue(false)
})
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
const tick = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }
const render = async (node: ReactNode) => { await act(async () => root.render(node)); await tick() }
const button = (text: string) => Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((item) => item.textContent?.trim() === text || item.getAttribute('aria-label') === text)
async function click(text: string) { const target = button(text); expect(target, text).toBeDefined(); await act(async () => target!.click()); await tick() }
const field = <T extends HTMLElement = HTMLInputElement>(name: string) => document.querySelector<T>(`[name="${name}"]`)!
async function fill(name: string, value: string) {
  await act(async () => {
    const input = field<HTMLInputElement | HTMLTextAreaElement>(name)
    Object.getOwnPropertyDescriptor(input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const search = () => field('complaint-search')
const key = async (value: string) => { await act(async () => { search().dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true })) }); await tick(20) }
const chips = () => Array.from(host.querySelectorAll('.complaint-chip > span')).map((item) => item.textContent)
const options = () => Array.from(host.querySelectorAll('[aria-label="Complaints"] [role="option"]')).map((item) => item.textContent)
const addDialog = () => document.querySelector<HTMLElement>('[role="dialog"].complaint-add-modal')
const submitAdd = async () => { await act(async () => { addDialog()!.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) }); await tick(20) }
const status = () => document.getElementById(search().getAttribute('aria-describedby')!.split(' ').at(-1)!)!.textContent
const editor = (role = doctor) => <EncounterForm user={role} patient={patient} admission={admission} onClose={vi.fn()} onSaved={vi.fn()} />

it('loads the active complaints once and searches them ignoring capitals and extra spaces', async () => {
  await render(editor())
  expect(complaintsApi.options).toHaveBeenCalledOnce()
  expect(search().getAttribute('role')).toBe('combobox'); expect(search().placeholder).toBe('Search complaints…')
  await fill('complaint-search', '  HEAD  '); expect(options()).toEqual(['Headache']); expect(status()).toBe('1 complaint found. Use the up and down arrow keys to choose.')
  await fill('complaint-search', 'e'); expect(options()).toEqual(['Example complaint', 'Fever', 'Headache'])
})

it('chooses several complaints by keyboard and touch, never offers one twice, and removes one by its named button', async () => {
  await render(editor())
  await fill('complaint-search', 'fev'); await key('Enter')
  await fill('complaint-search', 'he'); await key('ArrowDown'); await key('Enter')
  expect(chips()).toEqual(['Fever', 'Headache']); expect(status()).toBe('Headache added. 2 complaints selected.')
  await fill('complaint-search', 'c'); expect(options()).toEqual(['Coughs', 'Example complaint'])
  await act(async () => host.querySelector<HTMLElement>('[aria-label="Complaints"] [role="option"]')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))); await tick()
  expect(chips()).toEqual(['Fever', 'Headache', 'Coughs'])
  await click('Remove Fever'); expect(chips()).toEqual(['Headache', 'Coughs']); expect(document.activeElement).toBe(search())
  expect(status()).toBe('Fever removed. 2 complaints selected.')
})

it('brings the complaint and medicine lists into view when they open, so a phone never leaves them below the screen', async () => {
  const proto = Element.prototype as { scrollIntoView?: (options?: ScrollIntoViewOptions) => void }
  const original = proto.scrollIntoView, scrolled: string[] = []
  proto.scrollIntoView = function (this: Element, options?: ScrollIntoViewOptions) { scrolled.push(`${this.getAttribute('aria-label') ?? this.className} ${JSON.stringify(options)}`) }
  try {
    await render(editor())
    await fill('complaint-search', 'fe'); expect(scrolled).toEqual(['Complaints {"block":"nearest"}'])
    await fill('complaint-search', 'fev'); expect(scrolled).toHaveLength(1) // still open: not moved again while typing
    await key('Enter'); await fill('complaint-search', 'he'); expect(scrolled).toEqual(['Complaints {"block":"nearest"}', 'Complaints {"block":"nearest"}'])
    await click('Add medication'); await fill('medication-medicine', 'para')
    expect(scrolled.at(-1)).toBe('Medicines {"block":"nearest"}')
  } finally { if (original) proto.scrollIntoView = original; else delete proto.scrollIntoView }
})

it('adds a missing complaint without leaving the record, selects it at once and keeps the whole draft', async () => {
  await render(editor())
  await fill('clinicalNotes', 'Synthetic note'); await fill('treatmentPlan', 'Synthetic plan')
  await click('Add diagnosis'); await fill('diagnosis-0-description', 'Synthetic diagnosis')
  await fill('complaint-search', 'fever'); await key('Enter')
  await fill('complaint-search', '  joint   pain '); expect(host.querySelector('.medication-picker-empty p')?.textContent).toBe('No complaints match “joint pain”. Check the spelling, or add it to the catalog.')
  await click('Add “joint pain” to catalog')
  const dialog = addDialog()!
  expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe('Add complaint to catalog')
  expect(dialog.closest('form.clinical-form')).toBeNull(); expect(field('catalog-complaint-name').value).toBe('joint pain')
  expect(document.querySelector(`label[for="${field('catalog-complaint-name').id}"]`)?.textContent).toBe('Complaint name')
  expect(document.activeElement).toBe(field('catalog-complaint-name'))
  await fill('catalog-complaint-name', 'Joint Pain'); await submitAdd()
  expect(complaintsApi.create).toHaveBeenCalledExactlyOnceWith('Joint Pain'); expect(encountersApi.create).not.toHaveBeenCalled()
  expect(addDialog()).toBeNull(); expect(chips()).toEqual(['Fever', 'Joint Pain']); expect(document.activeElement).toBe(search())
  expect(status()).toBe('Joint Pain was added to the catalog and selected.')
  expect([field('clinicalNotes').value, field('treatmentPlan').value, field('diagnosis-0-description').value]).toEqual(['Synthetic note', 'Synthetic plan', 'Synthetic diagnosis'])
  // Offered straight away (it is chosen already, so it is not listed twice).
  await fill('complaint-search', 'joint'); expect(host.textContent).toContain('Already chosen for this record: Joint Pain.'); expect(host.querySelector('.medication-add-catalog')).toBeNull()
  await act(async () => { host.querySelector('form.clinical-form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) }); await tick()
  expect(vi.mocked(encountersApi.create).mock.calls[0]![0]).toMatchObject({ complaints: [{ complaintId: 'complaint-fever' }, { complaintId: 'complaint-joint' }],
    clinicalNotes: 'Synthetic note', treatmentPlan: 'Synthetic plan', diagnoses: [{ description: 'Synthetic diagnosis', code: null, notes: null }] })
})

it.each([
  ['an active duplicate', new ApiError(409, 'Exists', 'COMPLAINT_ALREADY_EXISTS'), 'This complaint already exists in the catalog.', true],
  ['an inactive duplicate', new ApiError(409, 'Inactive', 'COMPLAINT_EXISTS_INACTIVE'), 'This complaint already exists but is inactive. Contact an Administrator to reactivate it.', false],
  ['a refusal', new ApiError(403, 'Permission denied', 'FORBIDDEN'), 'Your account cannot add complaints to the catalog. Contact an Administrator.', false],
  ['a server failure', new ApiError(500, 'Prisma P2002 raw', 'INTERNAL_ERROR'), 'OsagyefoCare could not complete this just now. Please try again in a moment. Trying again is safe; a complaint is never added twice.', false],
])('explains %s on the name field and never reactivates anything', async (_label, failure, message, offersExisting) => {
  vi.mocked(complaintsApi.create).mockRejectedValue(failure)
  const reactivate = vi.spyOn(complaintsApi, 'reactivate')
  await render(editor())
  await fill('complaint-search', 'feverish'); await click('Add “feverish” to catalog')
  await fill('catalog-complaint-name', 'FEVER'); await submitAdd()
  const input = field('catalog-complaint-name'), error = document.getElementById(input.getAttribute('aria-describedby')!.split(' ').at(-1)!)
  expect([input.getAttribute('aria-invalid'), error?.textContent]).toEqual(['true', message])
  expect(addDialog()!.textContent).not.toMatch(/Prisma|raw/)
  expect(Boolean(button('Use Fever'))).toBe(offersExisting); expect(reactivate).not.toHaveBeenCalled()
  if (offersExisting) { await click('Use Fever'); expect(addDialog()).toBeNull(); expect(chips()).toEqual(['Fever']) }
})

it('closes the add dialog alone with Escape, keeping the record open', async () => {
  await render(editor())
  await fill('complaint-search', 'rash on hands'); await click('Add “rash on hands” to catalog')
  await act(async () => { field('catalog-complaint-name').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) }); await tick(20)
  expect(addDialog()).toBeNull(); expect(host.querySelector('form.clinical-form')).not.toBeNull(); expect(window.confirm).not.toHaveBeenCalled()
})

it('offers no add action without the right to add, and shows complaints typed before the catalog until removed', () => {
  const selected: SelectedComplaint[] = [{ key: 1, complaintId: null, name: 'Older typed complaint' }]
  const catalog = { items: complaintOptions, retry: vi.fn(), include: vi.fn() }
  act(() => root.render(<ComplaintPicker catalog={catalog} selected={selected} nextKey={() => 2} onChange={vi.fn()} canAddToCatalog={false} />))
  expect(host.querySelector('.complaint-chip.is-legacy')?.textContent).toContain('Older typed complaint')
  expect(host.textContent).toContain('Typed before the complaint list: “Older typed complaint”.')
  act(() => { search().value = 'zz'; search().dispatchEvent(new Event('input', { bubbles: true })) })
  expect(host.querySelector('.medication-add-catalog')).toBeNull()
})

it('gives the Complaint Catalog to administrators only, with the same controls as the Medication Catalog', async () => {
  const item = (name: string, active = true): CatalogComplaint => ({ ...joint, id: `id-${name}`, name, active })
  vi.spyOn(complaintsApi, 'list').mockResolvedValue({ items: [item('Fever'), item('Chills', false)], pagination: { page: 1, limit: 20, total: 2, totalPages: 1 } })
  vi.spyOn(complaintsApi, 'deactivate').mockResolvedValue({ complaint: item('Fever', false) })
  vi.spyOn(complaintsApi, 'reactivate').mockResolvedValue({ complaint: item('Chills') })
  await render(<ComplaintCatalog role="ADMIN" />)
  expect(host.querySelector('h2')?.textContent).toBe('Complaint list')
  expect(Array.from(host.querySelectorAll('.catalog-item')).map((row) => [row.querySelector('.catalog-name')?.textContent, row.querySelector('.status')?.textContent])).toEqual([['Fever', 'Active'], ['Chills', 'Inactive']])
  await click('Deactivate Fever')
  expect(document.getElementById(document.querySelector('[role="dialog"]')!.getAttribute('aria-describedby')!)?.textContent).toContain('will no longer appear when Medical Officers record complaints')
  await act(async () => Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find((b) => b.textContent === 'Deactivate')!.click()); await tick()
  expect(complaintsApi.deactivate).toHaveBeenCalledWith('id-Fever'); expect(host.querySelector('.notice')?.textContent).toContain('Fever deactivated')
  await click('Reactivate Chills'); expect(complaintsApi.reactivate).toHaveBeenCalledWith('id-Chills')
  await render(<ComplaintCatalog role="DOCTOR_IN_CHARGE" />); expect(host.textContent).toContain('Administrator access required')
  expect(navItemsByRole.Admin.map((entry) => viewLabels[entry.label])).toContain('Complaint Catalog')
  expect([allowedView('ADMIN', 'Complaints'), allowedView('DOCTOR_IN_CHARGE', 'Complaints'), allowedView('RECORDS_OFFICER', 'Complaints')]).toEqual(['Complaints', 'Overview', 'Overview'])
})

it('requires Sex (Male or Female) for a new registration, marked on the field, in a labelled group', async () => {
  vi.spyOn(patientsApi, 'create').mockResolvedValue({ patient: basePatient })
  await render(<PatientModal role="RECORDS_OFFICER" onCreated={vi.fn()} onClose={vi.fn()} />)
  const group = host.querySelector('fieldset.patient-sex')!
  expect(group.querySelector('legend')?.textContent).toBe('Sex')
  expect(Array.from(group.querySelectorAll<HTMLInputElement>('input[type="radio"]')).map((input) => [input.labels?.[0]?.textContent, input.required])).toEqual([['Male', true], ['Female', true]])
  await fill('firstName', 'Ama'); await fill('lastName', 'Mensah')
  await act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) }); await tick()
  expect(patientsApi.create).not.toHaveBeenCalled(); expect(host.querySelector('[role="alert"]')?.textContent).toContain('Choose the patient’s sex: Male or Female.')
  expect(document.activeElement).toBe(host.querySelector('#patient-sex-male')); expect(group.getAttribute('aria-describedby')).toBe('patient-sex-missing')
  await act(async () => host.querySelector<HTMLInputElement>('#patient-sex-female')!.click())
  await act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) }); await tick()
  expect(patientsApi.create).toHaveBeenCalledWith(expect.objectContaining({ sex: 'FEMALE' }), expect.any(String))
})

it('shows Sex on the patient record, and "Not recorded" for earlier patients, recordable by Records staff', async () => {
  vi.spyOn(patientsApi, 'get').mockResolvedValue({ patient: { ...basePatient, sex: null } })
  await render(<PatientDetail id={basePatient.id} user={user} onBack={vi.fn()} onChanged={vi.fn()} />)
  const facts = Array.from(host.querySelectorAll('.patient-demographics > div')).map((row) => [row.querySelector('dt')?.textContent, row.querySelector('dd')?.textContent])
  expect(facts[0]).toEqual(['Sex', 'Not recorded']); expect(host.querySelector('.detail-meta')?.textContent).toContain('Sex not recorded')
  await click('Edit details')
  expect(host.querySelector('#patient-sex-help')?.textContent).toBe('Not recorded yet. Choose Male or Female if known; it is never guessed.')
  expect(host.querySelector<HTMLInputElement>('#patient-sex-male')!.required).toBe(false)
  vi.mocked(patientsApi.get).mockResolvedValue({ patient: { ...basePatient, sex: 'MALE' } })
  await render(<PatientDetail key="male" id={basePatient.id} user={user} onBack={vi.fn()} onChanged={vi.fn()} />)
  expect(Array.from(host.querySelectorAll('.patient-demographics dd'))[0]?.textContent).toBe('Male')
})

it('styles the complaint chips and sex options for phones and both themes with tokens only', () => {
  const records = readFileSync(resolve('src/features/records/records.css'), 'utf8'), patients = readFileSync(resolve('src/features/patients/patients.css'), 'utf8')
  const chips = records.slice(records.indexOf('/* Complaints: chosen complaints'), records.indexOf('/* Medication history'))
  expect(chips).toContain('.complaint-chips { display: flex; flex-wrap: wrap;'); expect(chips).toContain('.complaint-chip > span { min-width: 0; overflow-wrap: anywhere; }')
  const sex = patients.slice(patients.indexOf('/* Sex:'))
  for (const css of [chips, sex]) expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i)
  expect(sex).toContain('.patient-sex-options label:has(input:focus-visible) { outline: 3px solid var(--focus);')
})
