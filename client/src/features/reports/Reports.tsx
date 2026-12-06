import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { RefreshCw } from 'lucide-react'
import type { BackendRole } from '../../api/auth'
import { reportBuckets, reportsApi, type AdmissionReport, type ManagementReport, type PatientReport, type ReportQuery } from '../../api/reports'
import { ManagementReportView } from './ManagementReportView'
import { AdmissionRegisterSection, PatientRegisterSection } from '../report-registers/RegisterSections'
import { ClinicalActivitySection } from '../clinical-reports/ClinicalActivitySection'
import { KpiCard, ReportFeedback, ReportSkeleton, SectionHead } from './ReportParts'
import { TrendChart } from './TrendChart'
import { customRange, isRangeProblem, presetRange, rangeDates, rangeLabel, type RangePreset, type RangeProblem, type ReportBucket } from './report-time'
import { formatCount, generatedLabel, reportKinds, reportTitles, useKeyedRead, type ReportKind } from './report-utils'
import './reports.css'

type Preset = RangePreset | 'custom'
type Applied = { preset: Preset; bucket: ReportBucket; from: string; to: string }
type Draft = { preset: Preset; bucket: ReportBucket; fromDate: string; toDate: string }
type Loaded = { kind: 'patients'; report: PatientReport } | { kind: 'admissions'; report: AdmissionReport } | { kind: 'management'; report: ManagementReport }
  | { kind: 'clinical'; report?: undefined }
const presets: [Preset, string][] = [['last7', 'Last 7 days'], ['last30', 'Last 30 days'], ['month', 'This month'], ['last90', 'Last 90 days'], ['custom', 'Custom dates']]
const bucketLabels: Record<ReportBucket, string> = { day: 'Day', week: 'Week', month: 'Month' }
const lower = (bucket: ReportBucket) => bucketLabels[bucket].toLowerCase()

async function load(kind: ReportKind, query: ReportQuery, signal: AbortSignal): Promise<Loaded> {
  if (kind === 'patients') return { kind, report: await reportsApi.patients(query, signal) }
  if (kind === 'management') return { kind, report: await reportsApi.management(query, signal) }
  // Clinical activity loads its own list (with its filters and pages) below the period.
  if (kind === 'clinical') return { kind }
  return { kind, report: await reportsApi.admissions(query, signal) }
}

function PatientView({ report }: { report: PatientReport }) {
  const { bucket } = report.range
  return <>
    <section className="report-section" aria-labelledby="patients-now">
      <SectionHead id="patients-now" title="Current status"><p>Counts right now. They don’t depend on the reporting period.</p></SectionHead>
      <div className="kpi-grid">
        <KpiCard label="Active patients" value={formatCount(report.snapshot.activePatients)} detail="Registered and not archived." />
        <KpiCard label="Archived patients" value={formatCount(report.snapshot.archivedPatients)} detail="Kept on record; an archived patient can be reactivated." />
      </div>
    </section>
    <section className="report-section" aria-labelledby="patients-period">
      <SectionHead id="patients-period" title="In this reporting period"><p>Patients are counted by registration date, including patients archived since.</p></SectionHead>
      <div className="kpi-grid"><KpiCard label="Patients registered" value={formatCount(report.summary.registrationsInRange)} detail={`${rangeLabel(report.range)} (Ghana dates).`} /></div>
      {report.summary.registrationsInRange === 0
        ? <p className="report-empty">No patients were registered in this period.</p>
        : <TrendChart title={`Patients registered per ${lower(bucket)}`} unit="patients registered" bucket={bucket} periods={report.series.map((row) => row.period)}
          series={[{ label: 'Patients registered', tone: 'primary', values: report.series.map((row) => row.registrations) }]} />}
    </section>
  </>
}
function AdmissionView({ report }: { report: AdmissionReport }) {
  const { summary, series, range } = report
  return <>
    <section className="report-section" aria-labelledby="admissions-now">
      <SectionHead id="admissions-now" title="Current status"><p>Right now, regardless of the reporting period.</p></SectionHead>
      <div className="kpi-grid"><KpiCard label="Currently admitted" value={formatCount(report.snapshot.currentAdmissions)} detail="Patients in the infirmary now." /></div>
    </section>
    <section className="report-section" aria-labelledby="admissions-period">
      <SectionHead id="admissions-period" title="In this reporting period"><p>Admissions are counted by admission time and discharges by discharge time, each in its own period. A readmission counts as a new admission.</p></SectionHead>
      <div className="kpi-grid">
        <KpiCard label="Admissions" value={formatCount(summary.admissionsInRange)} detail={`${rangeLabel(range)} (Ghana dates).`} />
        <KpiCard label="Discharges" value={formatCount(summary.dischargesInRange)} detail={`${rangeLabel(range)} (Ghana dates).`} />
      </div>
      {!summary.admissionsInRange && !summary.dischargesInRange ? <p className="report-empty">No admissions or discharges were recorded in this period.</p>
        : <TrendChart title={`Admissions and discharges per ${lower(range.bucket)}`} unit="admissions and discharges" bucket={range.bucket} periods={series.map((row) => row.period)} series={[
          { label: 'Admissions', tone: 'primary', values: series.map((row) => row.admissions) },
          { label: 'Discharges', tone: 'secondary', values: series.map((row) => row.discharges) }]} />}
    </section>
  </>
}

export function Reports({ role }: { role: BackendRole }) {
  const kinds = reportKinds(role)
  if (!kinds.length) return <section className="panel reports-workspace"><p className="report-empty">No reports are available to this account.</p></section>
  return <ReportWorkspace kinds={kinds} />
}
function ReportWorkspace({ kinds }: { kinds: ReportKind[] }) {
  const [selected, setKind] = useState<ReportKind>(kinds[0]!)
  // Only a report this role may read can ever be active.
  const kind = kinds.includes(selected) ? selected : kinds[0]!
  const [applied, setApplied] = useState<Applied>(() => ({ preset: 'last30', bucket: 'day', ...presetRange('last30', Date.now()) }))
  const [draft, setDraft] = useState<Draft>({ preset: 'last30', bucket: 'day', fromDate: '', toDate: '' })
  const [problem, setProblem] = useState<RangeProblem>(), [revision, setRevision] = useState(0)
  const tabs = useRef<HTMLDivElement>(null)
  const query: ReportQuery = { from: applied.from, to: applied.to, bucket: applied.bucket }
  const { data, loading, error } = useKeyedRead(JSON.stringify([kind, query, revision]), (signal) => load(kind, query, signal))
  const dates = rangeDates(applied)
  const pending = draft.preset !== applied.preset || draft.bucket !== applied.bucket
    || (draft.preset === 'custom' && (draft.fromDate !== dates.first || draft.toDate !== dates.last))
  function changePreset(preset: Preset) {
    setProblem(undefined)
    setDraft((current) => ({ ...current, preset, ...(preset === 'custom' && !current.fromDate && !current.toDate ? { fromDate: dates.first, toDate: dates.last } : {}) }))
  }
  function apply(event: FormEvent) {
    event.preventDefault()
    let range: { from: string; to: string }
    if (draft.preset === 'custom') {
      const result = customRange(draft.fromDate, draft.toDate)
      if (isRangeProblem(result)) { setProblem(result); document.querySelector<HTMLInputElement>(`[name="${result.field === 'from' ? 'reportFrom' : 'reportTo'}"]`)?.focus(); return }
      range = result
    } else range = presetRange(draft.preset, Date.now())
    setProblem(undefined); setApplied({ preset: draft.preset, bucket: draft.bucket, ...range }); setRevision((n) => n + 1)
  }
  function tabKey(event: KeyboardEvent<HTMLButtonElement>) {
    const index = kinds.indexOf(kind)
    const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: kinds.length - 1 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    const target = kinds[(next + kinds.length) % kinds.length]!
    setKind(target); tabs.current?.querySelector<HTMLButtonElement>(`#report-tab-${target}`)?.focus()
  }
  const described = (field: 'from' | 'to') => ['report-utc-help', problem?.field === field ? 'report-range-error' : ''].filter(Boolean).join(' ')
  const title = reportTitles[kind]
  const panel = <>
    <form className="report-filters" onSubmit={apply} noValidate aria-label="Reporting period">
      <label className="report-field">Reporting period
        <select name="reportPeriod" value={draft.preset} onChange={(event) => changePreset(event.target.value as Preset)}>
          {presets.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
      {draft.preset === 'custom' && <>
        <label className="report-field">From (Ghana date)
          <input type="date" name="reportFrom" value={draft.fromDate} aria-invalid={problem?.field === 'from'} aria-describedby={described('from')} onChange={(event) => { setProblem(undefined); setDraft((current) => ({ ...current, fromDate: event.target.value })) }} /></label>
        <label className="report-field">To (Ghana date, inclusive)
          <input type="date" name="reportTo" value={draft.toDate} aria-invalid={problem?.field === 'to'} aria-describedby={described('to')} onChange={(event) => { setProblem(undefined); setDraft((current) => ({ ...current, toDate: event.target.value })) }} /></label>
      </>}
      {kind !== 'clinical' && <fieldset className="report-buckets">
        <legend>Group by</legend>
        <div className="report-segments">{reportBuckets.map((bucket) => <label key={bucket}>
          <input type="radio" name="reportBucket" value={bucket} checked={draft.bucket === bucket} onChange={() => setDraft((current) => ({ ...current, bucket }))} />{bucketLabels[bucket]}</label>)}</div>
      </fieldset>}
      <div className="report-filter-actions">
        <button className="button button-primary">Apply</button>
        <button type="button" className="button button-ghost" aria-label="Refresh report" disabled={loading} onClick={() => setRevision((n) => n + 1)}><RefreshCw size={17} aria-hidden="true" />Refresh</button>
      </div>
      {problem && <p id="report-range-error" className="report-field-error" role="alert">{problem.message}</p>}
      <p id="report-utc-help" className="report-hint">Reporting periods use Ghana calendar dates (GMT), and weeks start on Monday.{pending && ' Select Apply to update the report.'}</p>
    </form>
    <div className="report-results" aria-busy={loading}>
      {loading && <ReportSkeleton label={`Loading ${title.toLowerCase()}…`} cards={kind === 'patients' ? 2 : kind === 'management' ? 5 : kind === 'clinical' ? 0 : 3} />}
      {error !== undefined && <ReportFeedback error={error} onRetry={() => setRevision((n) => n + 1)} />}
      {data && <>
        {data.report ? <div className="report-meta">
          <p><strong>{rangeLabel(data.report.range)}</strong> (Ghana dates) · grouped by {lower(data.report.range.bucket)}</p>
          <p>Generated <time dateTime={data.report.generatedAt}>{generatedLabel(data.report.generatedAt)}</time></p>
        </div> : <div className="report-meta"><p><strong>{rangeLabel(applied)}</strong> (Ghana dates)</p></div>}
        {data.kind === 'patients' && <><PatientView report={data.report} /><PatientRegisterSection period={{ from: applied.from, to: applied.to }} /></>}
        {data.kind === 'admissions' && <><AdmissionView report={data.report} /><AdmissionRegisterSection period={{ from: applied.from, to: applied.to }} /></>}
        {data.kind === 'management' && <ManagementReportView report={data.report} query={query} />}
        {data.kind === 'clinical' && <ClinicalActivitySection period={{ from: applied.from, to: applied.to }} />}
      </>}
    </div>
  </>
  if (kinds.length === 1) return <section className="panel reports-workspace" aria-labelledby="report-title">
    <h2 id="report-title" className="report-title">{title}</h2>{panel}
  </section>
  return <div className="panel reports-workspace">
    <div ref={tabs} role="tablist" aria-label="Report type" className="report-tabs">
      {kinds.map((item) => <button key={item} id={`report-tab-${item}`} type="button" role="tab" aria-selected={kind === item} aria-controls="report-panel"
        tabIndex={kind === item ? 0 : -1} onClick={() => setKind(item)} onKeyDown={tabKey}>{reportTitles[item]}</button>)}
    </div>
    <div id="report-panel" role="tabpanel" aria-labelledby={`report-tab-${kind}`}>{panel}</div>
  </div>
}
