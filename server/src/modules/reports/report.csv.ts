import { MANAGEMENT_DEFINITIONS, percent, type ManagementReport } from './report.management.js'
import { csvFile, isoDateTime, periodDates, type Cell } from './report.format.js'

// The management report as one table with four columns (Section, Item, Value, Percentage), so the
// whole report filters, sorts and pivots in Excel. Percentages are plain numbers with one decimal (no
// % sign) so they can be used in calculations. Aggregate counts only, as on screen.
export function renderManagementCsv(report: ManagementReport) {
  const rows: Cell[][] = [['Section', 'Item', 'Value', 'Percentage']]
  const add = (section: string, item: string, value: Cell, share: number | null = null) => rows.push([section, item, value, share])
  const { first, last } = periodDates(report.range)
  add('Report', 'Title', 'Management report'); add('Report', 'System', 'OsagyefoCare Infirmary Records')
  add('Report', 'Period start (Ghana date)', first); add('Report', 'Period end (Ghana date, inclusive)', last)
  add('Report', 'Grouped by', report.range.bucket); add('Report', 'Generated (Ghana time, GMT)', isoDateTime(report.generatedAt))
  add('Report', 'Contents', 'Aggregate counts only: no patient names, numbers, clinical notes, diagnoses or medicines')
  if (report.empty) add('Report', 'Note', 'No activity was recorded for this reporting period.')

  const { activity } = report
  add('Patient activity', 'Patients registered', activity.registrations)
  add('Patient activity', 'Admissions', activity.admissions)
  add('Patient activity', 'Discharges', activity.discharges)
  add('Patient activity', 'Clinical records written', activity.clinicalRecords)
  add('Patient activity', 'Clinical records written - finalized', activity.finalizedRecords)
  add('Patient activity', 'Clinical records written - drafts', activity.draftRecords)
  add('Patient activity', 'Currently admitted (when generated)', activity.currentAdmissions)

  for (const [section, counts] of [['Patient sex - patients registered', report.sex.registrations], ['Patient sex - admissions', report.sex.admissions]] as const) {
    const total = counts.male + counts.female + counts.notRecorded
    add(section, 'Male', counts.male, percent(counts.male, total)); add(section, 'Female', counts.female, percent(counts.female, total))
    add(section, 'Not recorded', counts.notRecorded, percent(counts.notRecorded, total)); add(section, 'Total', total, total ? 100 : null)
  }

  const { complaints } = report
  for (const row of complaints.ranked) add('Complaints', row.name, row.count, percent(row.count, complaints.total))
  if (complaints.freeText) add('Complaints', 'Recorded as free text before the complaint list', complaints.freeText, percent(complaints.freeText, complaints.total))
  add('Complaints', 'Total complaints recorded', complaints.total, complaints.total ? 100 : null)
  add('Complaints', 'Clinical records with at least one complaint', complaints.recordsWithComplaints)

  for (const row of report.series) {
    add('Trend - patients registered', row.period, row.registrations)
    add('Trend - admissions', row.period, row.admissions)
    add('Trend - discharges', row.period, row.discharges)
  }
  for (const [measure, method] of MANAGEMENT_DEFINITIONS) add('Definitions', measure, method)
  return csvFile(rows)
}
