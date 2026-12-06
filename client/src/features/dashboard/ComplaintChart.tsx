import type { ManagementReport } from '../../api/reports'
import { KpiCard } from '../reports/ReportParts'
import { formatCount } from '../reports/report-utils'

export function ComplaintChart({ complaints }: { complaints: ManagementReport['complaints'] }) {
  const categories = [...complaints.ranked.map(({ name, count }) => ({ name, count }))]
  if (complaints.freeText) categories.push({ name: 'Historical free text (unmatched)', count: complaints.freeText })
  categories.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
  const top = categories.slice(0, 10), maximum = top[0]?.count ?? 0
  const leaders = categories.filter((row) => row.count === maximum)
  return <>
    <div className="kpi-grid complaint-kpis">
      <KpiCard label="Total complaints recorded" value={formatCount(complaints.total)} detail="Complaint occurrences, not patients" />
      <KpiCard label="Records containing complaints" value={formatCount(complaints.recordsWithComplaints)} detail="Draft and finalized clinical records" />
      <KpiCard label="Most frequently recorded complaint" value={top[0]?.name ?? 'None recorded'} detail={maximum ? `${formatCount(maximum)} occurrences${leaders.length > 1 ? `; tied with ${leaders.length - 1} other categories` : ''}` : 'No complaints in this period'} />
    </div>
    {!complaints.total ? <p className="chart-empty">No presenting complaints recorded for this period.</p> : <figure className="complaint-chart">
      <figcaption>{categories.length > 10 ? `Ten most common categories of ${categories.length}.` : `${categories.length} complaint categories.`} Percentages use all {formatCount(complaints.total)} complaint occurrences.</figcaption>
      <ol className="complaint-bars" aria-label="Complaints ranked by occurrence count">
        {top.map((row) => <li key={row.name}>
          <div className="complaint-bar-label"><span>{row.name}</span><strong>{formatCount(row.count)} <span>({(row.count / complaints.total * 100).toFixed(1)}%)</span></strong></div>
          <div className="complaint-bar-track" aria-hidden="true"><div style={{ width: `${row.count / maximum * 100}%` }} /></div>
        </li>)}
      </ol>
    </figure>}
    <p className="chart-note">Presenting complaints as recorded, not confirmed diagnoses or disease prevalence. Includes draft and finalized records by time of care; excludes voided records. Historical text matches catalog names where possible; unmatched text is grouped without revealing its contents. Multiple complaints on one record count separately.</p>
  </>
}
