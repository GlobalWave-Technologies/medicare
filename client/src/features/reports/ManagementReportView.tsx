import { reportsApi, type ManagementReport, type ReportQuery, type SexCounts } from '../../api/reports'
import { ExportBar } from './ExportBar'
import { KpiCard, SectionHead } from './ReportParts'
import { TrendChart } from './TrendChart'
import { rangeLabel } from './report-time'
import { formatCount } from './report-utils'

const share = (count: number, total: number) => total ? `${(Math.round((count / total) * 1000) / 10).toFixed(1)}%` : '–'
const unitWord = { day: 'day', week: 'week', month: 'month' } as const
// How each figure is counted (the same wording as the PDF and CSV).
const managementDefinitions: [string, string][] = [
  ['Patients registered', 'Patients whose registration date is in the period, including patients archived since.'],
  ['Admissions', 'Admissions whose admission time is in the period. A readmission is a new admission, never a new registration.'],
  ['Discharges', 'Discharges whose discharge time is in the period, whenever the patient was admitted.'],
  ['Clinical records written', 'Records whose recorded time of care is in the period: finalized and draft are counted separately; voided records are excluded.'],
  ['Currently admitted', 'Patients in the infirmary when the report was generated. It does not depend on the period.'],
  ['Patient sex', 'Patients registered in the period, and the patient of each admission in the period. “Not recorded” means the patient was registered before sex was recorded; it is never guessed.'],
  ['Most common complaints', 'Complaints on clinical records written in the period (finalized and draft), counted once per record. Reported as recorded: no diagnosis is inferred.'],
]

// The management report (Phase 19H): aggregate counts for the period, ready for decisions, with PDF
// (reading, printing, meetings) and CSV (spreadsheets) downloads of the same figures. It contains no
// patient names or numbers, clinical notes, diagnoses or medicines, and never links a complaint to a person.
export function ManagementReportView({ report, query }: { report: ManagementReport; query: ReportQuery }) {
  const { activity, complaints, range } = report
  const period = `${rangeLabel(range)} (Ghana dates)`
  const sexTotal = (counts: SexCounts) => counts.male + counts.female + counts.notRecorded
  const registered = report.sex.registrations, admitted = report.sex.admissions
  const top = complaints.ranked.slice(0, 10), rest = complaints.ranked.slice(10), restCount = rest.reduce((sum, row) => sum + row.count, 0)
  return <>
    <ExportBar formats={['pdf', 'csv']} run={(format) => reportsApi.exportManagement(query, format)}
      description={<>PDF for reading, printing and meetings; CSV for Excel and further analysis. Both contain the figures shown here for this period{report.empty ? ' (with a note that no activity was recorded)' : ''}, and no patient-identifiable details.</>} />
    {report.empty && <p className="report-empty report-empty-period" role="status">No activity was recorded for this reporting period.</p>}
    <section className="report-section" aria-labelledby="management-activity">
      <SectionHead id="management-activity" title="Patient activity"><p>Counts for {period}. Currently admitted is the number right now.</p></SectionHead>
      <div className="kpi-grid">
        <KpiCard label="Patients registered" value={formatCount(activity.registrations)} detail="By registration date." />
        <KpiCard label="Admissions" value={formatCount(activity.admissions)} detail="By admission time; readmissions count again." />
        <KpiCard label="Discharges" value={formatCount(activity.discharges)} detail="By discharge time." />
        <KpiCard label="Clinical records written" value={formatCount(activity.clinicalRecords)} detail={`${formatCount(activity.finalizedRecords)} finalized · ${formatCount(activity.draftRecords)} draft; voided excluded.`} />
        <KpiCard label="Currently admitted" value={formatCount(activity.currentAdmissions)} detail="Patients in the infirmary now." />
      </div>
    </section>
    <section className="report-section" aria-labelledby="management-sex">
      <SectionHead id="management-sex" title="Patient sex"><p>Patients registered in the period, and the patient of each admission in the period. “Not recorded” means the patient was registered before sex was recorded; it is never guessed.</p></SectionHead>
      <div className="report-table-wrap" role="region" aria-label="Patient sex table" tabIndex={0}><table className="report-table">
        <caption className="visually-hidden">Patient sex: patients registered and admissions in {period}</caption>
        <thead><tr><th scope="col">Sex</th><th scope="col">Patients registered</th><th scope="col">Share</th><th scope="col">Admissions</th><th scope="col">Share</th></tr></thead>
        <tbody>{([['Male', 'male'], ['Female', 'female'], ['Not recorded', 'notRecorded']] as const).map(([label, key]) => <tr key={key}>
          <th scope="row">{label}</th><td>{formatCount(registered[key])}</td><td>{share(registered[key], sexTotal(registered))}</td>
          <td>{formatCount(admitted[key])}</td><td>{share(admitted[key], sexTotal(admitted))}</td></tr>)}</tbody>
        <tfoot><tr><th scope="row">Total</th><td>{formatCount(sexTotal(registered))}</td><td>{sexTotal(registered) ? '100.0%' : '–'}</td>
          <td>{formatCount(sexTotal(admitted))}</td><td>{sexTotal(admitted) ? '100.0%' : '–'}</td></tr></tfoot>
      </table></div>
    </section>
    <section className="report-section" aria-labelledby="management-complaints">
      <SectionHead id="management-complaints" title="Most common complaints"><p>Complaints as recorded on clinical records written in the period (a record may list several). They are reported as recorded: no diagnosis is inferred from them.</p></SectionHead>
      {!complaints.total ? <p className="report-empty">No complaints were recorded on clinical records in this period.</p>
        : <div className="report-table-wrap" role="region" aria-label="Most common complaints table" tabIndex={0}><table className="report-table">
          <caption className="visually-hidden">Most common complaints in {period}</caption>
          <thead><tr><th scope="col">Rank</th><th scope="col">Complaint</th><th scope="col">Records</th><th scope="col">Share of complaints</th></tr></thead>
          <tbody>
            {top.map((row, index) => <tr key={row.name}><td>{index + 1}</td><th scope="row">{row.name}{!row.active && <small> (no longer offered)</small>}</th>
              <td>{formatCount(row.count)}</td><td>{share(row.count, complaints.total)}</td></tr>)}
            {restCount > 0 && <tr><td /><th scope="row">Other listed complaints ({rest.length})</th><td>{formatCount(restCount)}</td><td>{share(restCount, complaints.total)}</td></tr>}
            {complaints.freeText > 0 && <tr><td /><th scope="row">Recorded as free text before the complaint list</th><td>{formatCount(complaints.freeText)}</td><td>{share(complaints.freeText, complaints.total)}</td></tr>}
          </tbody>
          <tfoot><tr><td /><th scope="row">Total complaints recorded</th><td>{formatCount(complaints.total)}</td><td>100.0%</td></tr></tfoot>
        </table></div>}
    </section>
    <section className="report-section" aria-labelledby="management-trend">
      <SectionHead id="management-trend" title="Admissions and discharges"><p>Admissions by admission time and discharges by discharge time, each in its own period.</p></SectionHead>
      {!activity.admissions && !activity.discharges ? <p className="report-empty">No admissions or discharges were recorded in this period.</p>
        : <TrendChart title={`Admissions and discharges per ${unitWord[range.bucket]}`} unit="admissions and discharges" bucket={range.bucket} periods={report.series.map((row) => row.period)} series={[
          { label: 'Admissions', tone: 'primary', values: report.series.map((row) => row.admissions) },
          { label: 'Discharges', tone: 'secondary', values: report.series.map((row) => row.discharges) }]} />}
    </section>
    <section className="report-section" aria-labelledby="management-definitions">
      <SectionHead id="management-definitions" title="How these figures are counted"><p>Periods are Ghana calendar dates (GMT). The downloads carry the same definitions.</p></SectionHead>
      <dl className="report-definitions">{managementDefinitions.map(([measure, method]) => <div key={measure}><dt>{measure}</dt><dd>{method}</dd></div>)}</dl>
    </section>
  </>
}
