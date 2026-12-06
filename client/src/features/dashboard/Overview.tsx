import { PatientNumber } from '../../components/ui/PatientNumber'
import { useState } from 'react'
import { ArrowRight, Plus, RefreshCw } from 'lucide-react'
import type { BackendRole } from '../../api/auth'
import { admissionsApi, type AdmissionStatus } from '../../api/admissions'
import { dashboardApi, type Dashboard } from '../../api/dashboard'
import type { View } from '../../types/index'
import { personName } from '../../lib/people'
import type { PatientView } from '../patients/Patients'
import { KpiCard, ReportFeedback } from '../reports/ReportParts'
import { formatCount, plural } from '../reports/report-utils'
import { ComplaintChart } from './ComplaintChart'
import { customRange, isRangeProblem, rangeLabel, type UtcRange } from '../reports/report-time'
import { ActivityChart } from './ActivityChart'
import { activitySummary, chartPeriods, periodQuery, useAutoRefresh, useLiveRead, type ChartPeriod } from './dashboard-utils'
import '../reports/reports.css'
import './dashboard.css'

type Go = (view: View, patientView?: PatientView) => void
const timeOnly = (value: string) => new Intl.DateTimeFormat(undefined, { timeStyle: 'short', timeZone: 'UTC' }).format(new Date(value))
const displayTime = (value: string) => `${new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(value))} GMT`

// Each card answers one operational question. Patient visit counts are infirmary-wide
// aggregates for every role; a Medical Officer also sees their own unfinished records.
function cards(data: Dashboard, go: Go) {
  const admitted = <KpiCard key="admitted" label="Currently at Infirmary" value={formatCount(data.snapshot.currentAdmissions)} detail="Patients at the infirmary now"
    action={{ label: 'View patients currently at the infirmary', onClick: () => go('Patients', 'admitted') }} />
  const today = [
    <KpiCard key="admissions" label="Check-ins today" value={formatCount(data.today.admissions)} detail="Since midnight (GMT)" />,
    <KpiCard key="discharges" label="Check-outs today" value={formatCount(data.today.discharges)} detail="Since midnight (GMT)"
      action={{ label: 'View completed visits', onClick: () => go('Patients', 'discharged') }} />,
  ]
  if (data.role === 'DOCTOR_IN_CHARGE') return [admitted, ...today, <KpiCard key="drafts" label="My unfinished records" value={formatCount(data.snapshot.currentAuthoredDrafts)}
    detail="Drafts to finalize before check-out" action={{ label: 'Open medical records', onClick: () => go('Medical records') }} />]
  const patients = <KpiCard key="patients" label="Total patients" value={formatCount(data.snapshot.activePatients)}
    detail={data.snapshot.archivedPatients ? `Active records (${plural(data.snapshot.archivedPatients, 'archived record')} kept separately)` : 'Active patient records'}
    action={{ label: 'View patients', onClick: () => go('Patients') }} />
  if (data.role === 'RECORDS_OFFICER') return [admitted, patients, ...today]
  return [admitted, patients, ...today, <KpiCard key="staff" label="Staff active now" value={formatCount(data.snapshot.staffActiveNow)}
    detail={`${plural(data.snapshot.staffSignedInToday, 'person', 'people')} signed in today`} action={{ label: 'Open Staff Activity', onClick: () => go('Activity') }} />]
}

// The latest visits; the full lists are in Patients.
function RecentStays({ status, revision, automatic, onOpen }: { status: AdmissionStatus; revision: number; automatic: boolean; onOpen: () => void }) {
  const { data, error, loading } = useLiveRead(status, revision, (signal) => admissionsApi.list({ status, limit: 5 }, signal, automatic))
  const current = status === 'ADMITTED', id = `recent-${status.toLowerCase()}`
  return <section className="panel recent-stays" aria-labelledby={id} aria-busy={loading}>
    <div className="recent-stays-head"><h2 id={id}>{current ? 'Recent Visits' : 'Recent Check-outs'}</h2>
      <button type="button" className="kpi-action" onClick={onOpen}>View all<span className="visually-hidden"> {current ? 'patients currently at the infirmary' : 'completed visits'}</span><ArrowRight size={16} aria-hidden="true" /></button></div>
    {loading && <div className="recent-skeleton" aria-hidden="true">{[0, 1, 2].map((n) => <span key={n} />)}</div>}
    {error !== undefined && !data && <ReportFeedback error={error} subject="dashboard" />}
    {data && (data.items.length ? <ul className="recent-stays-list">{data.items.map((item) => <li key={item.id}>
      <div><strong>{personName(item.patient)}</strong><PatientNumber className="recent-number" value={item.patient.patientNumber} /></div>
      <div className="recent-meta"><span>{item.roomNumber}</span><span>{current ? `Checked in ${displayTime(item.admittedAt)}` : `Checked out ${item.dischargedAt ? displayTime(item.dischargedAt) : ''}`}</span></div>
    </li>)}</ul> : <p className="report-empty-note">{current ? 'No patients are currently at the infirmary.' : 'No completed visits yet.'}</p>)}
  </section>
}

export function Overview({ role, onView, onRegister }: { role: BackendRole; onView: Go; onRegister?: () => void }) {
  const [period, setPeriod] = useState<ChartPeriod>('last30')
  const [view, setView] = useState<'complaints' | 'admissions'>('complaints')
  const [custom, setCustom] = useState<UtcRange>()
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [rangeError, setRangeError] = useState('')
  const [tick, refresh, automatic] = useAutoRefresh()
  const { data, error, loading, updating, sameKey } = useLiveRead(custom ? `${custom.from}/${custom.to}` : period, tick, (signal) => dashboardApi.get(custom ?? periodQuery(period, Date.now()), signal, automatic))
  const phrase = custom ? 'in the selected period' : chartPeriods.find(([value]) => value === period)![2]
  const title = view === 'complaints' ? 'Presenting Complaints' : 'Patient Visit Activity'
  return <div className="dashboard" aria-busy={loading}>
    <div className="dashboard-toolbar">
      <p className="dashboard-updated" role="status">{data ? <>Updated <time dateTime={data.generatedAt}>{timeOnly(data.generatedAt)}</time>{updating && ' · updating…'}</> : loading ? 'Loading current figures…' : 'Figures unavailable'}</p>
      <button type="button" className="button button-ghost" aria-label="Refresh overview" disabled={updating || loading} onClick={refresh}><RefreshCw size={17} aria-hidden="true" />Refresh</button>
      {onRegister && <button type="button" className="button button-primary dashboard-register" onClick={onRegister}><Plus size={17} aria-hidden="true" />Register patient</button>}
    </div>
    {error !== undefined && (data ? <p role="alert" className="dashboard-stale">The latest figures couldn’t be loaded, so the figures from {timeOnly(data.generatedAt)} are shown.
      <button type="button" className="button-link" onClick={refresh}>Try again</button></p> : <ReportFeedback error={error} subject="dashboard" onRetry={refresh} />)}
    <section aria-labelledby="overview-now" className="dashboard-now">
      <h2 id="overview-now" className="visually-hidden">Today</h2>
      {data ? <div className={`kpi-grid dashboard-kpis${role === 'ADMIN' ? ' kpi-five' : ''}`}>{cards(data, onView)}</div>
        : loading && <div className={`kpi-grid dashboard-kpis${role === 'ADMIN' ? ' kpi-five' : ''}`} aria-hidden="true">{(role === 'ADMIN' ? [0, 1, 2, 3, 4] : [0, 1, 2, 3]).map((n) => <div key={n} className="kpi-card skeleton-card"><span /><span /></div>)}</div>}
    </section>
    <section className="panel dashboard-chart" aria-labelledby="activity-title" aria-busy={updating}>
      <div role="group" aria-label="Dashboard visualization" className="report-segments">
        <button type="button" aria-pressed={view === 'complaints'} onClick={() => setView('complaints')}>Presenting Complaints</button>
        <button type="button" aria-pressed={view === 'admissions'} onClick={() => setView('admissions')}>Patient Visit Activity</button>
      </div>
      <div className="dashboard-chart-head">
        <div><h2 id="activity-title">{title}</h2>
          <p id="activity-summary">{data && sameKey && view === 'admissions' ? activitySummary(data.activity.admissions, data.activity.discharges, phrase, data.activity.series) : `Infirmary-wide, ${phrase}.`}</p></div>
        <div role="group" aria-label="Chart period" className="report-segments">
          {chartPeriods.map(([value, label]) => <button key={value} type="button" aria-pressed={!custom && period === value} onClick={() => { setPeriod(value); setCustom(undefined); setRangeError('') }}>{label}</button>)}
        </div>
      </div>
      <form className="dashboard-custom-range" onSubmit={(event) => {
        event.preventDefault()
        const selected = customRange(from, to)
        if (isRangeProblem(selected)) { setRangeError(selected.message); return }
        setRangeError(''); setCustom(selected)
      }}>
        <label>From <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
        <label>Through <input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
        <button type="submit" className="button button-ghost">Apply custom range</button>
        {rangeError && <p role="alert">{rangeError}</p>}
      </form>
      {data && sameKey && <p className="chart-note">{rangeLabel(data.range)} · Ghana time (GMT)</p>}
      {loading || (!sameKey && updating) ? <div className="chart-placeholder" role="status">Loading reporting period…</div>
        : data && sameKey && (view === 'complaints' ? <ComplaintChart complaints={data.complaints} />
          : <>{data.activity.admissions + data.activity.discharges === 0
            ? <p className="chart-empty">No patient visit activity recorded for this period.</p>
            : <ActivityChart series={data.activity.series} title={`${title} per day, ${phrase}`} busy={updating} />}
            <p className="chart-note">Visits are counted per Ghana calendar day (GMT): check-ins by check-in time and check-outs by check-out time.</p></>)}
      <p className="chart-note">Updates every minute while this page is open.</p>
    </section>
    <div className="recent-stays-grid">
      <RecentStays status="ADMITTED" revision={tick} automatic={automatic} onOpen={() => onView('Patients', 'admitted')} />
      {role !== 'DOCTOR_IN_CHARGE' && <RecentStays status="DISCHARGED" revision={tick} automatic={automatic} onOpen={() => onView('Patients', 'discharged')} />}
    </div>
  </div>
}
