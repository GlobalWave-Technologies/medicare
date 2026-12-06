import { CLINICAL_NOTICE, CONFIDENTIAL, ReportDocument, palette } from './pdf/document.js'
import { csvFile, formatCount, formatDate, formatDateTime, formatLongDate, formatLongDateTime, isoDateTime, periodDates, periodLabel, sexLabel,
  TIME_LABEL, type Cell } from './report.format.js'
import type { AdmissionRegister, PatientRegisterRow } from './report.registers.js'
import type { ClinicalActivityRow, ClinicalReport } from './report.clinical.js'
import type { AdmissionRegisterFilters, PatientRegisterFilters, ReportRange } from './report.validation.js'

type Range = Pick<ReportRange, 'from' | 'to'>
const muted = palette.muted
const statusLabel = { ADMITTED: 'At infirmary', NOT_ADMITTED: 'Not currently at infirmary', ARCHIVED: 'Archived' } as const
const sexFilter = { MALE: 'Male', FEMALE: 'Female', NOT_RECORDED: 'Not recorded' } as const

// The filters in use, in words, shown on the report so a reader knows what it contains.
function patientFilterText(filters: PatientRegisterFilters) {
  const parts = [filters.sex && `Sex: ${sexFilter[filters.sex]}`, filters.status && `Visit status: ${filters.status === 'ADMITTED' ? 'at infirmary' : 'not currently at infirmary'}`,
    filters.search && `Name or number contains “${filters.search}”`].filter(Boolean)
  return parts.length ? `Filters: ${parts.join(' · ')}` : 'Filters: none (every patient registered in the period)'
}
const basisText = (filters: AdmissionRegisterFilters, range: Range) => filters.basis === 'current' ? 'Active visits (whatever their check-in date)'
  : filters.basis === 'discharged' ? `Check-outs in ${periodLabel(range)} (Ghana calendar dates)` : `Check-ins in ${periodLabel(range)} (Ghana calendar dates)`
function admissionFilterText(filters: AdmissionRegisterFilters) {
  const parts = [filters.status && `Status: ${filters.status === 'ADMITTED' ? 'active' : 'completed'}`, filters.sex && `Sex: ${sexFilter[filters.sex]}`,
    filters.room && `Room contains “${filters.room}”`, filters.search && `Name or number contains “${filters.search}”`].filter(Boolean)
  return parts.length ? `Filters: ${parts.join(' · ')}` : 'Filters: none'
}
// CSV files open with the confidentiality notice and what the file contains, then one table.
const preamble = (title: string, lines: [string, Cell][], clinical = false): Cell[][] =>
  [[CONFIDENTIAL], ...(clinical ? [[CLINICAL_NOTICE]] : []), ['Report', `OsagyefoCare Infirmary Records - ${title}`], ...lines, []]

// ---- Patient register ---------------------------------------------------------------------------------
export function renderPatientRegisterPdf(rows: PatientRegisterRow[], range: Range, filters: PatientRegisterFilters, generatedAt: Date) {
  const period = periodLabel(range)
  const doc = new ReportDocument({ title: 'Patient register', confidentiality: 'confidential', created: generatedAt,
    meta: [`Patients registered: ${period} (Ghana calendar dates)`, patientFilterText(filters), `Generated: ${formatLongDateTime(generatedAt)}`],
    footer: `OsagyefoCare Infirmary Records · Patient register · ${period}` })
  const count = (test: (row: PatientRegisterRow) => boolean) => formatCount(rows.filter(test).length)
  doc.tiles([{ label: 'Patients listed', value: formatCount(rows.length) }, { label: 'Male', value: count((row) => row.sex === 'MALE') },
    { label: 'Female', value: count((row) => row.sex === 'FEMALE') }, { label: 'Sex not recorded', value: count((row) => !row.sex) },
    { label: 'Currently at Infirmary', value: count((row) => row.status === 'ADMITTED') }])
  doc.heading('Patients', 50)
  if (!rows.length) doc.paragraph('No patients match this period and these filters.', { color: muted })
  else doc.table([{ title: 'Patient number', width: 120 }, { title: 'Full name', width: 120 }, { title: 'Sex', width: 50 }, { title: 'Date of birth', width: 62 },
    { title: 'Age', width: 50 }, { title: 'Registered', width: 62 }, { title: 'Visit status', width: 68 }],
  rows.map((row) => ({ cells: [row.patientNumber, row.name, sexLabel(row.sex), row.dateOfBirth ? formatDate(row.dateOfBirth) : 'Not recorded', row.age,
    formatDate(row.registeredAt), statusLabel[row.status]] })), { continued: 'Patients' })
  doc.paragraph(`Ages are on ${formatLongDate(generatedAt)}. Registration dates are Ghana calendar dates. This register holds identity and visit status only: no clinical information.`, { size: 8, color: muted })
  return doc.finish()
}
export function renderPatientRegisterCsv(rows: PatientRegisterRow[], range: Range, filters: PatientRegisterFilters, generatedAt: Date) {
  const { first, last } = periodDates(range)
  return csvFile([...preamble('Patient register', [['Registered (Ghana dates)', `${first} to ${last}`], ['Filters', patientFilterText(filters).replace(/^Filters: /, '')],
    ['Generated (Ghana time, GMT)', isoDateTime(generatedAt)], ['Patients', rows.length]]),
  ['Patient number', 'Full name', 'Sex', 'Date of birth', `Age (on ${first === last ? first : isoDateTime(generatedAt).slice(0, 10)})`, 'Registered (Ghana date)', 'Visit status'],
  ...rows.map((row) => [row.patientNumber, row.name, sexLabel(row.sex), row.dateOfBirth ?? '', row.age, row.registeredAt.slice(0, 10), statusLabel[row.status]])])
}

// ---- Patient visit report -----------------------------------------------------------------------------
export function renderAdmissionRegisterPdf(report: AdmissionRegister, range: Range, filters: AdmissionRegisterFilters, generatedAt: Date) {
  const period = periodLabel(range)
  const doc = new ReportDocument({ title: 'Patient Visit Report', confidentiality: 'confidential', orientation: 'landscape', created: generatedAt,
    meta: [basisText(filters, range), admissionFilterText(filters), `Generated: ${formatLongDateTime(generatedAt)}`],
    footer: `OsagyefoCare Infirmary Records · Patient Visit Report · ${filters.basis === 'current' ? 'active visits' : period}` })
  doc.tiles([{ label: 'Check-ins in period', value: formatCount(report.summary.admittedInPeriod), detail: `Checked in ${period}` },
    { label: 'Check-outs in period', value: formatCount(report.summary.dischargedInPeriod), detail: `Checked out ${period}` },
    { label: 'Currently at Infirmary', value: formatCount(report.summary.currentlyAdmitted), detail: 'When generated' },
    { label: 'Visits listed', value: formatCount(report.rows.length), detail: 'Matching this report’s filters' },
    { label: 'Patients listed', value: formatCount(report.patients), detail: 'Each counted once, however many visits' }])
  doc.heading('Patient visits', 50)
  if (!report.rows.length) doc.paragraph('No visits match this period and these filters.', { color: muted })
  else doc.table([{ title: 'Visit number', width: 78 }, { title: 'Patient number', width: 118 }, { title: 'Patient name', width: 120 }, { title: 'Sex', width: 48 },
    { title: 'Room', width: 70 }, { title: 'Checked in (GMT)', width: 82 }, { title: 'Checked out (GMT)', width: 82 }, { title: 'Visit duration', width: 72 },
    { title: 'Status', width: 62 }],
  report.rows.map((row) => ({ cells: [row.admissionNumber, row.patientNumber, row.name, sexLabel(row.sex), row.room, formatDateTime(row.admittedAt),
    row.dischargedAt ? formatDateTime(row.dischargedAt) : '—', `${row.lengthOfStay.text}${row.lengthOfStay.ongoing ? ' so far' : ''}`,
    row.status === 'ADMITTED' ? 'Active' : 'Completed'] })), { continued: 'Patient visits' })
  doc.paragraph('Each visit is a separate row: a return visit is a new visit for the same patient, never a new registration. Visit duration runs from check-in to check-out, or to the time the report was generated for patients still at the infirmary. Room is the room at check-out, or the current room. Visit summaries are clinical and are not part of this report.', { size: 8, color: muted })
  return doc.finish()
}
export function renderAdmissionRegisterCsv(report: AdmissionRegister, range: Range, filters: AdmissionRegisterFilters, generatedAt: Date) {
  return csvFile([...preamble('Patient Visit Report', [['Showing', basisText(filters, range)], ['Filters', admissionFilterText(filters).replace(/^Filters: /, '')],
    ['Generated (Ghana time, GMT)', isoDateTime(generatedAt)], ['Check-ins in period', report.summary.admittedInPeriod], ['Check-outs in period', report.summary.dischargedInPeriod],
    ['Currently at Infirmary (when generated)', report.summary.currentlyAdmitted], ['Visits listed', report.rows.length], ['Patients listed', report.patients]]),
  ['Visit number', 'Patient number', 'Patient name', 'Sex', 'Room', 'Checked in (GMT)', 'Checked out (GMT)', 'Visit duration', 'Visit duration (hours)', 'Status'],
  ...report.rows.map((row) => [row.admissionNumber, row.patientNumber, row.name, sexLabel(row.sex), row.room, isoDateTime(row.admittedAt),
    row.dischargedAt ? isoDateTime(row.dischargedAt) : '', `${row.lengthOfStay.text}${row.lengthOfStay.ongoing ? ' so far' : ''}`, row.lengthOfStay.hours,
    row.status === 'ADMITTED' ? 'Active' : 'Completed'])])
}

// ---- Clinical reports (Medical Officers only) ---------------------------------------------------------
const clinicalTitles = { record: 'Clinical record', admission: 'Patient visit clinical report', history: 'Clinical history' } as const
export function renderClinicalPdf(report: ClinicalReport, generatedAt: Date, range?: Range) {
  const { patient } = report, title = clinicalTitles[report.kind]
  const scope = report.kind === 'record' ? `Clinical record ${report.reference}` : report.kind === 'admission' ? `All finalized clinical records for visit ${report.reference}`
    : `Finalized clinical records written ${periodLabel(range!)} (Ghana calendar dates)`
  const doc = new ReportDocument({ title, confidentiality: 'clinical', created: generatedAt,
    meta: [scope, `Generated: ${formatLongDateTime(generatedAt)}`], footer: `OsagyefoCare Infirmary Records · ${title} · Patient ${patient.patientNumber}` })
  doc.heading('Patient', 60)
  doc.keyValues([['Full name', patient.name], ['Patient number', patient.patientNumber], ['Sex', sexLabel(patient.sex)],
    ['Date of birth', patient.dateOfBirth ? formatLongDate(patient.dateOfBirth) : 'Not recorded'], ['Age', `${patient.age} (on ${formatLongDate(generatedAt)})`]], 3)
  const records = report.groups.reduce((total, group) => total + group.records.length, 0)
  if (!records && report.kind === 'history') doc.paragraph('No finalized clinical records were written for this patient in this period.', { color: muted })
  for (const group of report.groups) {
    const { admission } = group
    doc.heading(admission ? `Visit ${admission.admissionNumber}` : 'Records made before visit tracking', 90)
    if (admission) {
      doc.keyValues([['Visit number', admission.admissionNumber], ['Checked in (GMT)', formatDateTime(admission.admittedAt)], ['Room', admission.room],
        ['Status', admission.status === 'ADMITTED' ? 'Currently at infirmary' : 'Completed'],
        ['Checked out (GMT)', admission.dischargedAt ? formatDateTime(admission.dischargedAt) : 'Not checked out'],
        ['Checked out by', admission.dischargedBy ?? (admission.dischargedAt ? 'Not recorded' : '—')]], 3)
      if (admission.dischargeNotes) { doc.subheading('Visit summary'); doc.paragraph(admission.dischargeNotes) }
    }
    if (!group.records.length) doc.paragraph('There are no finalized clinical records for this visit. Draft records are not included in clinical reports.', { color: muted })
    for (const record of group.records) {
      const details = [`Written ${formatDateTime(record.occurredAt)}`, `Medical Officer: ${record.clinician}`,
        record.finalizedAt ? `Finalized ${formatDateTime(record.finalizedAt)}` : null, record.room ? `Room: ${record.room}` : null, `Times are ${TIME_LABEL}`].filter(Boolean)
      doc.band(`Clinical record ${record.reference}`, details.join(' · '))
      section(doc, 'Presenting complaints', record.complaints.length ? record.complaints.join('; ') : 'None recorded')
      section(doc, 'History summary', record.historySummary || 'Not recorded')
      section(doc, 'Clinical notes', record.clinicalNotes || 'Not recorded')
      doc.subheading('Diagnoses')
      if (!record.diagnoses.length) doc.paragraph('None recorded', { color: muted })
      record.diagnoses.forEach((diagnosis, index) => {
        doc.paragraph(`${index + 1}. ${diagnosis.description}${diagnosis.code ? ` (code ${diagnosis.code})` : ''}`, { gap: diagnosis.notes ? 1 : 4 })
        if (diagnosis.notes) doc.paragraph(diagnosis.notes, { indent: 14, size: 9, color: muted })
      })
      section(doc, 'Treatment plan', record.treatmentPlan || 'Not recorded')
      doc.subheading('Medications', 50)
      if (!record.medications.length) doc.paragraph('None prescribed', { color: muted })
      else doc.table([{ title: 'Medicine', width: 110 }, { title: 'Strength', width: 55 }, { title: 'Dose', width: 55 }, { title: 'Route', width: 60 },
        { title: 'Frequency', width: 70 }, { title: 'Duration', width: 55 }, { title: 'Instructions', width: 110 }],
      record.medications.map((item) => ({ cells: [item.medicine, item.strength ?? '—', item.dose ?? '—', item.route ?? '—', item.frequency ?? '—', item.duration ?? '—', item.notes ?? '—'] })),
      { continued: `Medications, record ${record.reference}` })
      if (record.followUpAt) section(doc, 'Follow-up', formatDateTime(record.followUpAt))
      if (record.amendments.length) {
        doc.subheading('Amendments (added after finalization)', 50)
        record.amendments.forEach((amendment, index) => {
          doc.paragraph(`Amendment ${index + 1} · ${formatDateTime(amendment.createdAt)} · ${amendment.author}`, { style: 'bold', size: 9, gap: 1 })
          doc.paragraph(`Reason: ${amendment.reason}`, { size: 9, color: muted, gap: 1, indent: 10 })
          doc.paragraph(amendment.content, { size: 9.5, indent: 10 })
        })
      }
      doc.rule()
    }
  }
  doc.paragraph('Finalized records only, exactly as stored: the original content of each record, followed by any amendments in the order they were added. Draft records are not included.', { size: 8, color: muted })
  return doc.finish()
}
function section(doc: ReportDocument, title: string, text: string) {
  doc.subheading(title, 30)
  doc.paragraph(text, { color: /^(Not recorded|None recorded)$/.test(text) ? muted : palette.body })
}

export function renderClinicalActivityCsv(rows: ClinicalActivityRow[], range: Range, clinician: 'all' | 'mine', search: string | undefined, generatedAt: Date) {
  const { first, last } = periodDates(range)
  return csvFile([...preamble('Clinical activity summary', [['Finalized records written (Ghana dates)', `${first} to ${last}`],
    ['Medical Officer', clinician === 'mine' ? 'My records only' : 'All Medical Officers'], ...(search ? [['Search', search] as [string, Cell]] : []),
    ['Generated (Ghana time, GMT)', isoDateTime(generatedAt)], ['Records', rows.length],
    ['Contents', 'A summary of each finalized record. Clinical notes, history, treatment plans and medication instructions are not included.']], true),
  ['Record reference', 'Written (GMT)', 'Finalized (GMT)', 'Patient number', 'Patient name', 'Sex', 'Age at record', 'Visit number',
    'Medical Officer', 'Presenting complaints', 'Diagnoses', 'Medicines prescribed', 'Amendments'],
  ...rows.map((row) => [row.reference, isoDateTime(row.occurredAt), row.finalizedAt ? isoDateTime(row.finalizedAt) : '', row.patientNumber, row.patientName,
    sexLabel(row.sex), row.age, row.admissionNumber ?? '', row.clinician, row.complaints.join('; '), row.diagnoses.join('; '), row.medicines.join('; '), row.amendments])])
}
