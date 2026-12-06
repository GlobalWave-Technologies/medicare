import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { renderManagementCsv } from '../src/modules/reports/report.csv.js'
import { percent, type ManagementReport } from '../src/modules/reports/report.management.js'
import { renderManagementPdf } from '../src/modules/reports/report.pdf.js'
import { renderAdmissionRegisterCsv, renderAdmissionRegisterPdf, renderClinicalActivityCsv, renderClinicalPdf, renderPatientRegisterCsv,
  renderPatientRegisterPdf } from '../src/modules/reports/report.render.js'
import { filePeriod, formatAge, lengthOfStay, reportFileName } from '../src/modules/reports/report.format.js'
import type { PatientRegisterRow } from '../src/modules/reports/report.registers.js'
import type { ClinicalReport } from '../src/modules/reports/report.clinical.js'
import { pdfObjects, pdfPages, pdfText } from './helpers/pdf-text.js'

// Phase 19H/19I: the dependency-free PDF writer (embedded Unicode fonts, logo, branded layout) and
// the CSV writer, for every report.
const start = Date.parse('2026-11-01T00:00:00Z'), DAY = 86400000
function report(overrides: Partial<ManagementReport> = {}, days = 7): ManagementReport {
  const series = Array.from({ length: days }, (_, index) => ({ period: new Date(start + index * DAY).toISOString().slice(0, 10), registrations: index % 3, admissions: index % 4, discharges: index % 2 }))
  return {
    generatedAt: '2026-11-24T09:30:00.000Z', range: { from: '2026-11-01T00:00:00.000Z', to: new Date(start + days * DAY).toISOString(), bucket: 'day', timezone: 'UTC' },
    activity: { registrations: 12, admissions: 9, discharges: 7, clinicalRecords: 11, finalizedRecords: 9, draftRecords: 2, currentAdmissions: 4 },
    sex: { registrations: { male: 5, female: 6, notRecorded: 1 }, admissions: { male: 4, female: 5, notRecorded: 0 } },
    complaints: { ranked: [{ name: 'Fever', count: 6, active: true }, { name: 'Headache', count: 3, active: false }], freeText: 1, total: 10, recordsWithComplaints: 8 },
    series, empty: false, ...overrides,
  }
}
const now = new Date('2026-11-25T14:05:00Z'), month = { from: new Date('2026-11-01T00:00:00Z'), to: new Date('2026-12-01T00:00:00Z') }
const patients = (count: number, name = (index: number) => `Synthetic Patient${index}`): PatientRegisterRow[] => Array.from({ length: count }, (_, index) => ({
  patientNumber: `PT-${String(index).padStart(8, '0')}-AAAA-4BBB-8CCC-DDDDEEEEFFFF`, name: name(index), sex: (['MALE', 'FEMALE', null] as const)[index % 3]!,
  dateOfBirth: index % 4 ? '1990-05-17' : null, age: index % 4 ? '36 years' : 'Not recorded', registeredAt: new Date(start + index * 3600000).toISOString(),
  status: (['ADMITTED', 'NOT_ADMITTED', 'ARCHIVED'] as const)[index % 3]! }))
const csv = (body: Buffer) => body.toString('utf8')
const footerOrHeader = (text: string) => /^Page \d+ of \d+$|^OsagyefoCare Infirmary Records( ·|$)|^CONFIDENTIAL/.test(text)

describe('CSV export', () => {
  it('quotes commas, quotes and line breaks, and guards cells that would run as formulas', () => {
    const names = ['Pain, chest', 'The "worst" ache', 'Line\nbreak', '=SUM(A1:A9)', '+1 Fever', '-Cough', '@Ulcer', 'Plain']
    const text = csv(renderManagementCsv(report({ complaints: { ranked: names.map((name) => ({ name, count: 1, active: true })), freeText: 0, total: names.length, recordsWithComplaints: 4 } })))
    for (const cell of ['"Pain, chest"', '"The ""worst"" ache"', '"Line\nbreak"', "'=SUM(A1:A9)", "'+1 Fever", "'-Cough", "'@Ulcer", 'Complaints,Plain,1,12.5']) expect(text).toContain(cell)
  })
  it('writes UTF-8 with a byte-order mark and CRLF lines, keeping Ghanaian letters and long values whole', () => {
    const long = 'Ɛfua Kɔfiwaa Ɖzidzɔ Ŋkansah-Agbeko ' + 'Ʋɔ'.repeat(200)
    const body = renderPatientRegisterCsv(patients(3, () => long), month, {}, now)
    expect([...body.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const text = csv(body)
    expect(text.split('\r\n').length).toBeGreaterThan(5); expect(text.replace(/\r\n/g, '')).not.toMatch(/\n/)
    expect(text.split(long).length - 1).toBe(3)
  })
  it('names files by report and period: a whole month by its month, any other period by its dates', () => {
    expect(reportFileName('management-report', month, 'pdf')).toBe('osagyefocare-management-report-2026-11.pdf')
    expect(reportFileName('patient-register', month, 'csv')).toBe('osagyefocare-patient-register-2026-11.csv')
    expect(reportFileName('admissions', { from: new Date('2026-11-03T00:00:00Z'), to: new Date('2026-11-10T00:00:00Z') }, 'pdf')).toBe('osagyefocare-admissions-2026-11-03-to-2026-11-09.pdf')
    expect(filePeriod({ from: new Date('2026-11-24T00:00:00Z'), to: new Date('2026-11-25T00:00:00Z') })).toBe('2026-11-24')
    expect(filePeriod({ from: new Date('2026-11-01T00:00:00Z'), to: new Date('2026-11-25T00:00:00Z') })).toBe('2026-11-01-to-2026-11-24')
    expect(filePeriod({ from: new Date('2024-02-01T00:00:00Z'), to: new Date('2024-03-01T00:00:00Z') })).toBe('2024-02')
  })
  it('gives percentages to one decimal place and none for an empty total', () => {
    expect([percent(1, 3), percent(2, 3), percent(5, 10), percent(0, 0)]).toEqual([33.3, 66.7, 50, null])
  })
  it('keeps the management CSV aggregate, with finalized and draft records and how each figure is counted', () => {
    const text = csv(renderManagementCsv(report()))
    for (const line of ['Patient activity,Clinical records written,11,', 'Patient activity,Clinical records written - finalized,9,', 'Patient activity,Clinical records written - drafts,2,',
      'Report,"Generated (Ghana time, GMT)",2026-11-24 09:30,', 'Definitions,Currently admitted,']) expect(text).toContain(line)
    expect(text).toContain('Aggregate counts only'); expect(text).not.toContain('CONFIDENTIAL')
  })
  it('opens detailed CSVs with the confidentiality notice and keeps one table of exactly the listed fields', () => {
    const lines = csv(renderPatientRegisterCsv(patients(2), month, { sex: 'FEMALE', search: 'Patient' }, now)).replace(/^﻿/, '').split('\r\n')
    expect(lines[0]).toBe('CONFIDENTIAL — AUTHORIZED HOSPITAL STAFF ONLY')
    expect(lines).toContain('Patient number,Full name,Sex,Date of birth,Age (on 2026-11-25),Registered (Ghana date),Admission status')
    expect(lines).toContain('Patients,2'); expect(lines.some((line) => line.startsWith('Filters,Sex: Female'))).toBe(true)
    const activity = csv(renderClinicalActivityCsv([{ reference: 'MR-1', occurredAt: '2026-11-02T09:00:00.000Z', finalizedAt: '2026-11-02T10:00:00.000Z', patientNumber: 'PT-1',
      patientName: '=cmd|calc', sex: 'MALE', age: '7 months', admissionNumber: 'AD-1', clinician: 'Esi Appiah', complaints: ['Fever', 'Coughs'], diagnoses: ['Malaria'],
      medicines: ['Paracetamol'], amendments: 1 }], month, 'all', undefined, now)).split('\r\n')
    expect(activity.slice(0, 2)).toEqual(['﻿CONFIDENTIAL — AUTHORIZED HOSPITAL STAFF ONLY',
      'Contains confidential patient medical information. Handle in accordance with infirmary confidentiality and data protection policies.'])
    expect(activity).toContain("MR-1,2026-11-02 09:00,2026-11-02 10:00,PT-1,'=cmd|calc,Male,7 months,AD-1,Esi Appiah,Fever; Coughs,Malaria,Paracetamol,1")
    const header = activity.find((line) => line.startsWith('Record reference,'))!
    expect(header).toBe('Record reference,Written (GMT),Finalized (GMT),Patient number,Patient name,Sex,Age at record,Admission number,Medical Officer,Presenting complaints,Diagnoses,Medicines prescribed,Amendments')
    expect(header).not.toMatch(/notes|history|plan|instruction/i)
  })
  it('gives admission spreadsheets an exact length of stay in hours as well as words', () => {
    const admittedAt = new Date('2026-11-02T08:00:00Z'), stay = lengthOfStay(admittedAt, new Date('2026-11-02T14:20:00Z'))
    const text = csv(renderAdmissionRegisterCsv({ total: 1, patients: 1, summary: { admittedInPeriod: 1, dischargedInPeriod: 1, currentlyAdmitted: 0 }, rows: [{ admissionNumber: 'AD-1',
      patientNumber: 'PT-1', name: 'Synthetic Patient', sex: null, room: 'Ward A', admittedAt: admittedAt.toISOString(), dischargedAt: '2026-11-02T14:20:00.000Z', status: 'DISCHARGED',
      lengthOfStay: { ...stay, ongoing: false } }] }, month, { basis: 'admitted' }, now))
    expect(text).toContain('AD-1,PT-1,Synthetic Patient,Not recorded,Ward A,2026-11-02 08:00,2026-11-02 14:20,6 h 20 min,6.3,Discharged')
  })
})

describe('age and length of stay', () => {
  it.each([
    ['2026-11-25', 'today', '0 days'], ['2026-11-24', 'yesterday', '1 day'], ['2026-10-26', '30 days before', '30 days'], ['2026-10-25', 'one month before', '1 month'],
    ['2025-12-26', '10 completed months before', '10 months'], ['2025-11-25', 'a year before', '1 year'], ['2025-11-26', 'a day short of a year', '11 months'],
    ['2024-02-29', 'a leap-day birth', '2 years'], ['1950-01-01', 'an older patient', '76 years'], ['2026-12-01', 'a future date', 'Not recorded'],
  ])('describes a birth date of %s (%s) as "%s" on 25 November 2026', (birth, _label, expected) => {
    expect(formatAge(birth, new Date('2026-11-25T23:30:00Z'))).toBe(expected)
  })
  it('says "Not recorded" for a missing date of birth, and counts months by calendar date', () => {
    expect(formatAge(null, now)).toBe('Not recorded')
    expect(formatAge('2026-01-31', new Date('2026-02-28T12:00:00Z'))).toBe('28 days'); expect(formatAge('2026-01-31', new Date('2026-03-01T12:00:00Z'))).toBe('1 month')
  })
  it('measures stays to the minute, including stays under a day, and gives hours for spreadsheets', () => {
    const at = new Date('2026-11-02T08:00:00Z'), after = (minutes: number) => lengthOfStay(at, new Date(at.getTime() + minutes * 60000))
    expect([after(0), after(45), after(60), after(380), after(1440), after(1440 + 240), after(3 * 1440 + 59)].map((stay) => [stay.text, stay.hours]))
      .toEqual([['0 min', 0], ['45 min', 0.8], ['1 h', 1], ['6 h 20 min', 6.3], ['1 day', 24], ['1 day 4 h', 28], ['3 days', 73]])
  })
})

describe('PDF export', () => {
  it('writes a structurally valid PDF: every cross-reference offset points at its object and every stream length is exact', () => {
    const pdf = renderManagementPdf(report()), text = pdf.toString('latin1'), xref = Number(/startxref\n(\d+)/.exec(text)![1])
    expect(text.startsWith('%PDF-1.7\n')).toBe(true); expect(text.slice(xref, xref + 5)).toBe('xref\n')
    const lines = text.slice(xref).split('\n'), count = Number(lines[1]!.split(' ')[1])
    const entries = lines.slice(3, 2 + count)
    entries.forEach((line, index) => expect(text.startsWith(`${index + 1} 0 obj`, Number(line.slice(0, 10)))).toBe(true))
    for (const match of text.matchAll(/\/Length (\d+) >>\nstream\n/g)) {
      const at = match.index! + match[0].length
      expect(text.slice(at + Number(match[1]), at + Number(match[1]) + 10)).toBe('\nendstream')
    }
  })
  it('embeds subset Unicode fonts with ToUnicode maps, so Ghanaian names print and copy exactly', () => {
    const names = ['Ɛfua Mensah', 'Kɔfi Boateng', 'Ɖzidzɔ Agbeko', 'Ɣeli Ʋɔ', 'Yaw Ŋkansah', 'Zoë Ørsted-Çelik']
    const pdf = renderPatientRegisterPdf(patients(names.length, (index) => names[index]!), month, {}, now), objects = [...pdfObjects(pdf).values()]
    expect(objects.filter((o) => o.dictionary.includes('/FontFile2')).length).toBeGreaterThanOrEqual(2)
    expect(objects.filter((o) => /\/BaseFont \/[A-Z]{6}\+NotoSans-(Regular|Bold) /.test(o.dictionary) && o.dictionary.includes('/Type0')).length).toBe(2)
    const text = pdfText(pdf)
    for (const name of names) expect(text).toContain(name)
    expect(text).not.toMatch(/\?{2,}/)
    // Subsetting keeps the file small: two fonts and the logo in well under 200 KB.
    expect(pdf.length).toBeLessThan(200000)
  })
  it('falls back to DejaVu Sans for symbols Noto Sans lacks, within the same line', () => {
    const pdf = renderClinicalPdf(clinical({ clinicalNotes: 'BP ≥ 140/90 → repeat in 4 hours; SpO₂ ≤ 92%' }), now)
    const line = pdfPages(pdf).flatMap((page) => page.items).find((item) => item.text.startsWith('BP ≥ 140/90'))!
    expect(line.text).toBe('BP ≥ 140/90 → repeat in 4 hours; SpO₂ ≤ 92%'); expect(line.fonts).toEqual(expect.arrayContaining(['F1', 'F3']))
  })
  it('wraps long names, numbers and notes inside their columns instead of cutting or overflowing them', () => {
    const long = 'Akosua Nyamekye Serwaa Agyeiwaa Owusu-Ansah-Boateng Konadu Asantewaa Bonsu Yeboah'
    const pages = pdfPages(renderPatientRegisterPdf(patients(1, () => long), month, {}, now))
    const runs = pages[0]!.runs, at = runs.findIndex((run) => long.startsWith(run) && run.length > 5)
    let joined = runs[at]!, next = at + 1
    while (joined.length < long.length) joined += (long[joined.length] === ' ' ? ' ' : '') + runs[next++]
    expect(joined).toBe(long)
    expect(runs.filter((run) => run.startsWith('PT-00000000-')).length).toBe(1)
  })
  it('continues long reports on numbered pages, repeating table headers and the running header', () => {
    const pages = pdfPages(renderPatientRegisterPdf(patients(150), month, {}, now)), total = pages.length
    expect(total).toBeGreaterThan(3)
    pages.forEach((page, index) => {
      expect(page.runs).toContain(`Page ${index + 1} of ${total}`)
      expect(page.runs).toContain('CONFIDENTIAL — AUTHORIZED HOSPITAL STAFF ONLY')
      expect(page.runs).toContain('Patient number')
      if (index) expect(page.runs.slice(0, 3)).toEqual(['OsagyefoCare Infirmary Records', 'Patient register', 'CONFIDENTIAL'])
    })
    // Every patient is listed once, none lost at a page break.
    expect(pages.flatMap((page) => page.runs).filter((run) => /^PT-\d{8}-$/.test(run) || /^PT-\d{8}-AAAA/.test(run)).length).toBe(150)
  })
  it('uses landscape pages for the admissions register and portrait for the others', () => {
    const admissions = renderAdmissionRegisterPdf({ total: 0, patients: 0, summary: { admittedInPeriod: 0, dischargedInPeriod: 0, currentlyAdmitted: 3 }, rows: [] }, month, { basis: 'admitted' }, now)
    const [landscape] = pdfPages(admissions), [portrait] = pdfPages(renderPatientRegisterPdf([], month, {}, now))
    expect(landscape!.width).toBeGreaterThan(landscape!.height); expect(portrait!.width).toBeLessThan(portrait!.height)
    expect(landscape!.text).toContain('No admissions match this period and these filters.'); expect(portrait!.text).toContain('No patients match this period and these filters.')
  })
  it('shows the OsagyefoCare identity, the infirmary logo, the title, period and generation time', () => {
    const pdf = renderManagementPdf(report({}, 30)), [first] = pdfPages(pdf)
    expect(first!.runs.slice(0, 4)).toEqual(['OsagyefoCare Infirmary Records', 'Kwame Nkrumah Hall Infirmary', 'AGGREGATE DATA', 'Management report'])
    expect(first!.text).toContain('Reporting period: 1 November 2026 – 30 November 2026 (Ghana calendar dates)')
    expect(first!.text).toContain('Generated: 24 November 2026, 09:30 Ghana time (GMT) · grouped by day')
    expect(first!.content).toMatch(/cm \/Logo Do/)
    const logo = [...pdfObjects(pdf).values()].find((o) => o.dictionary.includes('/Subtype /Image /Width 240'))!
    expect(logo.dictionary).toMatch(/\/SMask \d+ 0 R/)
  })
  it('keeps the aggregate notice on the management report and the confidentiality notices on detailed reports', () => {
    const management = pdfText(renderManagementPdf(report()))
    expect(management).toContain('Aggregate counts only. This report contains no patient names or numbers'); expect(management).not.toContain('CONFIDENTIAL')
    const register = pdfText(renderPatientRegisterPdf(patients(1), month, {}, now))
    expect(register).toContain('CONFIDENTIAL — AUTHORIZED HOSPITAL STAFF ONLY'); expect(register).not.toContain('Aggregate counts only')
    expect(register).not.toContain('Contains confidential patient medical information')
    const record = pdfText(renderClinicalPdf(clinical(), now)).replace(/\n/g, ' ')
    expect(record).toContain('CONFIDENTIAL — AUTHORIZED HOSPITAL STAFF ONLY')
    expect(record).toContain('Contains confidential patient medical information. Handle in accordance with infirmary confidentiality and data protection policies.')
  })
  it('labels the chart scale with whole numbers only, never the same number twice', () => {
    const scale = (value: ManagementReport) => {
      const page = pdfPages(renderManagementPdf(value)).find((candidate) => candidate.runs.includes('Admissions and discharges by day'))!
      const at = page.runs.indexOf('Discharges')
      return page.items.slice(at + 1).filter((item) => item.size === 8 && /^\d+$/.test(item.text)).map((item) => item.text)
    }
    const ones = report().series.map((row, index) => ({ ...row, admissions: index % 2, discharges: 0 }))
    expect(scale(report({ series: ones }))).toEqual(['0', '1'])
    expect(scale(report())).toEqual(['0', '2', '4'])
    const busy = report().series.map((row, index) => ({ ...row, admissions: index * 3, discharges: 1 }))
    expect(scale(report({ series: busy }))).toEqual(['0', '10', '20'])
  })
  it('never leaves a section heading alone at the bottom of a page', () => {
    for (let complaints = 0; complaints <= 14; complaints++) {
      const ranked = Array.from({ length: complaints }, (_, index) => ({ name: `Complaint ${index + 1}`, count: complaints - index, active: true }))
      const pages = pdfPages(renderManagementPdf(report({ complaints: { ranked, freeText: 0, total: ranked.reduce((sum, row) => sum + row.count, 0), recordsWithComplaints: complaints } }, 31)))
      for (const page of pages) {
        const content = page.items.filter((item) => !footerOrHeader(item.text) && item.text !== 'Management report')
        expect(content.at(-1)?.size, `page ending with a heading (${complaints} complaints)`).not.toBe(13)
      }
      const trend = pages.find((page) => page.runs.includes('Admissions and discharges by day'))!
      expect(trend.runs, `${complaints} complaints`).toContain('Discharges')
    }
  })
  it('leaves the chart out for more than 31 periods and keeps the table', () => {
    const long = pdfPages(renderManagementPdf(report({}, 120)))
    expect(long.some((page) => page.content.includes(' 9 9 re f'))).toBe(false)
    expect(long.filter((page) => page.runs.includes('Date')).length).toBeGreaterThanOrEqual(long.length - 2)
    expect(pdfPages(renderManagementPdf(report())).some((page) => (page.content.match(/ 9 9 re f/g) ?? []).length === 2)).toBe(true)
  })
  it('says plainly when a period had no activity', () => {
    const empty = report({ empty: true, activity: { registrations: 0, admissions: 0, discharges: 0, clinicalRecords: 0, finalizedRecords: 0, draftRecords: 0, currentAdmissions: 2 },
      sex: { registrations: { male: 0, female: 0, notRecorded: 0 }, admissions: { male: 0, female: 0, notRecorded: 0 } },
      complaints: { ranked: [], freeText: 0, total: 0, recordsWithComplaints: 0 } })
    const text = pdfText(renderManagementPdf(empty))
    for (const phrase of ['No activity was recorded for this reporting period.', 'No complaints were recorded on clinical records in this period.', 'No admissions, discharges or registrations were recorded in this period.'])
      expect(text).toContain(phrase)
  })
  it('makes its date and number formatters once, so long reports render quickly', () => {
    const source = (file: string) => readFileSync(new URL(`../src/modules/reports/${file}`, import.meta.url), 'utf8')
    const made = source('report.format.ts').split('\n').filter((line) => /new Intl\.|toLocale/.test(line))
    expect(made.length).toBeGreaterThan(0)
    for (const line of made) expect(line).toMatch(/^const \w+ = new Intl\.(DateTimeFormat|NumberFormat)\(/)
    for (const file of ['report.pdf.ts', 'report.render.ts', 'report.csv.ts', 'pdf/document.ts']) expect(source(file)).not.toMatch(/new Intl\.|toLocale/)
    const started = performance.now(), pdf = renderPatientRegisterPdf(patients(2000), month, {}, now)
    expect(pdfPages(pdf).length).toBeGreaterThan(40)
    expect(performance.now() - started).toBeLessThan(30000)
  })
})

describe('clinical PDF', () => {
  it('shows the patient, admission, each record in sections, medications and amendments after the original, exactly as stored', () => {
    const text = pdfText(renderClinicalPdf(clinical(), now))
    const order = ['Patient', 'Admission AD-2026-00001', 'Discharge notes', 'Clinical record MR-AAAA', 'Presenting complaints', 'Fever; Headache', 'History summary', 'Clinical notes',
      'Diagnoses', '1. Malaria (code B54)', 'Treatment plan', 'Medications', 'Artemether/', 'Amendments (added after finalization)', 'Reason: Result received']
    let at = 0
    for (const marker of order) { const next = text.indexOf(marker, at); expect(next, marker).toBeGreaterThanOrEqual(at); at = next }
    expect(text).toContain('Ɛfua Kɔfiwaa Mensah'); expect(text).toContain('Patient PT-CLINICAL-1')
    expect(text).not.toMatch(/\bDraft\b(?! records are not included)/)
  })
  it('says when an admission has no finalized records rather than printing drafts', () => {
    const empty: ClinicalReport = { ...clinical(), kind: 'admission', reference: 'AD-2026-00001', groups: [{ ...clinical().groups[0]!, records: [] }] }
    expect(pdfText(renderClinicalPdf(empty, now))).toContain('There are no finalized clinical records for this admission. Draft records are not included in clinical reports.')
  })
})

function clinical(overrides: Partial<ClinicalReport['groups'][number]['records'][number]> = {}): ClinicalReport {
  return { kind: 'record', reference: 'MR-AAAA', patient: { id: 'p', patientNumber: 'PT-CLINICAL-1', name: 'Ɛfua Kɔfiwaa Mensah', sex: 'FEMALE', dateOfBirth: '1994-03-12', age: '32 years' },
    groups: [{ admission: { id: 'a', admissionNumber: 'AD-2026-00001', room: 'Ward B', status: 'DISCHARGED', admittedAt: '2026-11-01T08:00:00.000Z', dischargedAt: '2026-11-04T10:00:00.000Z',
      dischargeNotes: 'Discharged well.', dischargedBy: 'Esi Appiah' },
    records: [{ reference: 'MR-AAAA', occurredAt: '2026-11-01T09:00:00.000Z', finalizedAt: '2026-11-01T10:00:00.000Z', clinician: 'Esi Appiah', room: 'Ward B', followUpAt: null,
      historySummary: 'No known allergies.', clinicalNotes: 'Fever for three days.', treatmentPlan: 'Antimalarial course.', complaints: ['Fever', 'Headache'],
      diagnoses: [{ description: 'Malaria', code: 'B54', notes: null }],
      medications: [{ medicine: 'Artemether/Lumefantrine', strength: '20/120 mg', dose: '4 tablets', route: 'Oral', frequency: 'Twice daily', duration: '3 days', notes: 'With food.' }],
      amendments: [{ reason: 'Result received', content: 'Blood film positive.', createdAt: '2026-11-02T09:00:00.000Z', author: 'Esi Appiah' }], ...overrides }] }] }
}
