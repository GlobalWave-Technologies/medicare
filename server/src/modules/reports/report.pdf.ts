import { MANAGEMENT_DEFINITIONS, percent, type ManagementReport } from './report.management.js'
import { ReportDocument } from './pdf/document.js'
import { formatCount, formatDate, formatDayMonth, formatLongDateTime, formatMonth, periodLabel } from './report.format.js'

const share = (value: number, total: number) => { const result = percent(value, total); return result === null ? '–' : `${result.toFixed(1)}%` }

// The management report: aggregate counts for the period, with how each figure is counted. It names
// no patient and keeps the aggregate-data notice.
export function renderManagementPdf(report: ManagementReport) {
  const period = periodLabel(report.range), bucket = report.range.bucket, unit = bucket === 'month' ? 'month' : bucket === 'week' ? 'week' : 'day'
  const periodName = (value: string) => bucket === 'month' ? formatMonth(value) : bucket === 'week' ? `Week of ${formatDate(value)}` : formatDate(value)
  const doc = new ReportDocument({
    title: 'Management report', confidentiality: 'aggregate', created: new Date(report.generatedAt),
    meta: [`Reporting period: ${period} (Ghana calendar dates)`, `Generated: ${formatLongDateTime(report.generatedAt)} · grouped by ${unit}`],
    footer: `OsagyefoCare Infirmary Records · Management report · ${period}`,
  })
  if (report.empty) doc.paragraph('No activity was recorded for this reporting period.', { style: 'bold', color: [0.3, 0.33, 0.39] })

  const { activity } = report
  doc.heading('Patient activity', 70)
  doc.tiles([
    { label: 'Patients registered', value: formatCount(activity.registrations), detail: 'Registered in the period' },
    { label: 'Check-ins', value: formatCount(activity.admissions), detail: 'Patient visits checked in during the period' },
    { label: 'Check-outs', value: formatCount(activity.discharges), detail: 'Patient visits checked out during the period' },
    { label: 'Clinical records written', value: formatCount(activity.clinicalRecords), detail: `${formatCount(activity.finalizedRecords)} finalized · ${formatCount(activity.draftRecords)} draft` },
    { label: 'Currently at Infirmary', value: formatCount(activity.currentAdmissions), detail: 'When generated; not tied to the period' },
  ])

  doc.heading('Patient sex', 120)
  const registered = report.sex.registrations, visitSex = report.sex.admissions
  const sum = (counts: typeof registered) => counts.male + counts.female + counts.notRecorded
  doc.table([{ title: 'Sex', width: 150 }, { title: 'Patients registered', width: 100, align: 'right' }, { title: 'Share', width: 70, align: 'right' },
    { title: 'Visits', width: 100, align: 'right' }, { title: 'Share', width: 70, align: 'right' }],
  [...([['Male', 'male'], ['Female', 'female'], ['Not recorded', 'notRecorded']] as const).map(([label, key]) => ({
    cells: [label, formatCount(registered[key]), share(registered[key], sum(registered)), formatCount(visitSex[key]), share(visitSex[key], sum(visitSex))] })),
  { cells: ['Total', formatCount(sum(registered)), sum(registered) ? '100.0%' : '–', formatCount(sum(visitSex)), sum(visitSex) ? '100.0%' : '–'], bold: true }])
  doc.paragraph('“Not recorded” means the patient was registered before sex was recorded; it is never guessed.', { size: 8.5, color: [0.3, 0.33, 0.39] })

  const { complaints } = report
  doc.heading('Most common complaints', 90)
  if (!complaints.total) doc.paragraph('No complaints were recorded on clinical records in this period.', { color: [0.3, 0.33, 0.39] })
  else {
    const top = complaints.ranked.slice(0, 10), rest = complaints.ranked.slice(10), restCount = rest.reduce((total, row) => total + row.count, 0)
    const rows = top.map((row, index) => ({ cells: [String(index + 1), row.active ? row.name : `${row.name} (no longer offered)`, formatCount(row.count), share(row.count, complaints.total)] }))
    if (restCount) rows.push({ cells: ['', `Other listed complaints (${rest.length})`, formatCount(restCount), share(restCount, complaints.total)] })
    if (complaints.freeText) rows.push({ cells: ['', 'Recorded as free text before the complaint list', formatCount(complaints.freeText), share(complaints.freeText, complaints.total)] })
    rows.push({ cells: ['', 'Total complaints recorded', formatCount(complaints.total), '100.0%'], bold: true } as typeof rows[number])
    doc.table([{ title: 'Rank', width: 44, align: 'right' }, { title: 'Complaint', width: 285 }, { title: 'Records', width: 80, align: 'right' }, { title: 'Share', width: 90, align: 'right' }], rows)
    doc.paragraph(`Complaints as recorded on ${formatCount(complaints.recordsWithComplaints)} clinical record${complaints.recordsWithComplaints === 1 ? '' : 's'} written in the period (drafts and finalized; voided records excluded). A record may list several complaints. Complaints are reported as recorded: no diagnosis is inferred from them.`, { size: 8.5, color: [0.3, 0.33, 0.39] })
  }

  const quiet = !activity.admissions && !activity.discharges && !activity.registrations, charted = !quiet && report.series.length <= 31
  doc.heading(`Patient Visit Activity by ${unit}`, charted ? 216 : 70)
  if (quiet) doc.paragraph('No patient visits were checked in or out and no patients were registered during this period.', { color: [0.3, 0.33, 0.39] })
  else {
    if (charted) doc.chart([{ label: 'Check-ins', values: report.series.map((row) => row.admissions) }, { label: 'Check-outs', values: report.series.map((row) => row.discharges) }],
      report.series.map((row) => bucket === 'month' ? formatMonth(row.period) : formatDayMonth(row.period)))
    doc.table([{ title: unit === 'day' ? 'Date' : unit === 'week' ? 'Week' : 'Month', width: 200 }, { title: 'Patients registered', width: 110, align: 'right' },
      { title: 'Check-ins', width: 95, align: 'right' }, { title: 'Check-outs', width: 95, align: 'right' }],
    [...report.series.map((row) => ({ cells: [periodName(row.period), formatCount(row.registrations), formatCount(row.admissions), formatCount(row.discharges)] })),
      { cells: ['Total', formatCount(activity.registrations), formatCount(activity.admissions), formatCount(activity.discharges)], bold: true }],
    { continued: `Patient Visit Activity by ${unit}` })
  }

  doc.heading('How these figures are counted', 60)
  doc.table([{ title: 'Measure', width: 150 }, { title: 'Counting method', width: 350 }], MANAGEMENT_DEFINITIONS.map(([measure, method]) => ({ cells: [measure, method] })))
  return doc.finish()
}
