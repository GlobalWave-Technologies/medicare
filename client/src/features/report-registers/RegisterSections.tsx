import { useId, useState, type FormEvent } from 'react'
import { LoadingRows } from '../../components/ui/LoadingRows'
import { Pagination } from '../../components/ui/Pagination'
import { registersApi, type AdmissionBasis, type AdmissionRegisterFilters, type PatientRegisterFilters, type SexFilter } from '../../api/report-registers'
import { ExportBar } from '../reports/ExportBar'
import { ReportFeedback, SectionHead } from '../reports/ReportParts'
import { plural, useKeyedRead } from '../reports/report-utils'
import { birthDate, patientStatusText, reportDate, reportDateTime, sexOptions, sexText } from './register-format'
import { ReportId } from './ReportId'
import './registers.css'

type Period = { from: string; to: string }
const LIMIT = 25
// The page resets when the period or the filters change (it is kept per query).
function usePage(key: string) {
  const [state, setState] = useState({ key, page: 1 })
  return [state.key === key ? state.page : 1, (page: number) => setState({ key, page })] as const
}
const blank = (value: string) => value.trim() || undefined

// ---- Patient register ---------------------------------------------------------------------------------
// Every patient registered in the period with identity and current visit status: never
// complaints, diagnoses, notes or medicines. Filters apply on submit, and downloads use them too.
export function PatientRegisterSection({ period }: { period: Period }) {
  const id = useId()
  const [draft, setDraft] = useState({ sex: '', status: '', search: '' }), [filters, setFilters] = useState<PatientRegisterFilters>({})
  const filterKey = JSON.stringify([period, filters]), [page, setPage] = usePage(filterKey)
  const [revision, setRevision] = useState(0)
  const query = { ...period, ...filters, page, limit: LIMIT }
  const { data, loading, error } = useKeyedRead(JSON.stringify([query, revision]), (signal) => registersApi.patientRegister(query, signal))
  function apply(event: FormEvent) {
    event.preventDefault()
    setFilters({ sex: (draft.sex || undefined) as SexFilter | undefined, status: (draft.status || undefined) as PatientRegisterFilters['status'], search: blank(draft.search) })
  }
  return <section className="report-section register-section" aria-labelledby={`${id}-title`} aria-busy={loading}>
    <SectionHead id={`${id}-title`} title="Patient register"><p>Patients registered in the period, oldest first, with their current visit status. Identity and visit status only: no clinical information.</p></SectionHead>
    <form className="register-filters" onSubmit={apply} aria-label="Patient register filters">
      <label className="report-field">Sex<select name="registerSex" value={draft.sex} onChange={(event) => setDraft({ ...draft, sex: event.target.value })}>
        {sexOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label className="report-field">Visit status<select name="registerStatus" value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value })}>
        <option value="">All</option><option value="ADMITTED">At infirmary</option><option value="NOT_ADMITTED">Not currently at infirmary</option></select></label>
      <label className="report-field register-search">Name or patient number<input name="registerSearch" type="search" maxLength={100} autoComplete="off" value={draft.search}
        onChange={(event) => setDraft({ ...draft, search: event.target.value })} /></label>
      <div className="register-filter-actions"><button className="button button-ghost">Apply filters</button>
        {(filters.sex || filters.status || filters.search) && <button type="button" className="button button-ghost" onClick={() => { setDraft({ sex: '', status: '', search: '' }); setFilters({}) }}>Clear filters</button>}</div>
    </form>
    {loading && <LoadingRows label="Loading the patient register…" />}
    {error !== undefined && <ReportFeedback error={error} onRetry={() => setRevision((n) => n + 1)} />}
    {data && !loading && <>
      <p className="register-count" role="status">{plural(data.total, 'patient')} {data.total === 1 ? 'matches' : 'match'} this period{filters.sex || filters.status || filters.search ? ' and these filters' : ''}.</p>
      <ExportBar formats={['pdf', 'csv']} rows={data.total} limits={data.exportLimits} run={(format) => registersApi.exportPatientRegister({ ...period, ...filters }, format)}
        description="Every patient matching this period and these filters (not just this page). Confidential: for authorized infirmary staff only." />
      {data.rows.length ? <div className="report-table-wrap" role="region" aria-label="Patient register table" tabIndex={0}><table className="report-table register-table">
        <caption className="visually-hidden">Patient register</caption>
        <thead><tr><th scope="col">Patient number</th><th scope="col">Full name</th><th scope="col">Sex</th><th scope="col">Date of birth</th><th scope="col">Age</th>
          <th scope="col">Registered</th><th scope="col">Visit status</th></tr></thead>
        <tbody>{data.rows.map((row) => <tr key={row.patientNumber}>
          <td className="register-id"><ReportId value={row.patientNumber} /></td><th scope="row">{row.name}</th><td>{sexText(row.sex)}</td><td>{birthDate(row.dateOfBirth)}</td>
          <td>{row.age}</td><td>{reportDate(row.registeredAt)}</td><td>{patientStatusText[row.status]}</td></tr>)}</tbody>
      </table></div> : <p className="report-empty">No patients match this period and these filters.</p>}
      <Pagination pagination={data.pagination} onPage={setPage} label="Patient register pages" />
    </>}
  </section>
}

// ---- Patient visit register ---------------------------------------------------------------------------
const basisOptions: [AdmissionBasis, string][] = [['admitted', 'Checked in during this period'], ['discharged', 'Checked out during this period'], ['current', 'Active visits']]
export function AdmissionRegisterSection({ period }: { period: Period }) {
  const id = useId()
  const [draft, setDraft] = useState({ basis: 'admitted' as AdmissionBasis, status: '', sex: '', room: '', search: '' })
  const [filters, setFilters] = useState<AdmissionRegisterFilters>({ basis: 'admitted' })
  const filterKey = JSON.stringify([period, filters]), [page, setPage] = usePage(filterKey)
  const [revision, setRevision] = useState(0)
  const query = { ...period, ...filters, page, limit: LIMIT }
  const { data, loading, error } = useKeyedRead(JSON.stringify([query, revision]), (signal) => registersApi.admissionRegister(query, signal))
  function apply(event: FormEvent) {
    event.preventDefault()
    setFilters({ basis: draft.basis, status: draft.basis === 'admitted' ? (draft.status || undefined) as AdmissionRegisterFilters['status'] : undefined,
      sex: (draft.sex || undefined) as SexFilter | undefined, room: blank(draft.room), search: blank(draft.search) })
  }
  const filtered = Boolean(filters.status || filters.sex || filters.room || filters.search)
  return <section className="report-section register-section" aria-labelledby={`${id}-title`} aria-busy={loading}>
    <SectionHead id={`${id}-title`} title="Patient visit register"><p>One row per visit: a return visit is a new visit for the same patient, never a new registration. Visit summaries are clinical and are not shown here.</p></SectionHead>
    <form className="register-filters" onSubmit={apply} aria-label="Patient visit register filters">
      <label className="report-field">Show<select name="registerBasis" value={draft.basis} onChange={(event) => setDraft({ ...draft, basis: event.target.value as AdmissionBasis })}>
        {basisOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      {draft.basis === 'admitted' && <label className="report-field">Status<select name="registerStatus" value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value })}>
        <option value="">All</option><option value="ADMITTED">Active</option><option value="DISCHARGED">Completed</option></select></label>}
      <label className="report-field">Sex<select name="registerSex" value={draft.sex} onChange={(event) => setDraft({ ...draft, sex: event.target.value })}>
        {sexOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label className="report-field">Room<input name="registerRoom" maxLength={100} autoComplete="off" value={draft.room} onChange={(event) => setDraft({ ...draft, room: event.target.value })} /></label>
      <label className="report-field register-search">Name, patient or visit number<input name="registerSearch" type="search" maxLength={100} autoComplete="off" value={draft.search}
        onChange={(event) => setDraft({ ...draft, search: event.target.value })} /></label>
      <div className="register-filter-actions"><button className="button button-ghost">Apply filters</button></div>
    </form>
    {filters.basis === 'current' && <p className="report-hint">Active visits for patients at the infirmary now: the reporting period doesn’t apply to this list.</p>}
    {loading && <LoadingRows label="Loading patient visits…" />}
    {error !== undefined && <ReportFeedback error={error} onRetry={() => setRevision((n) => n + 1)} />}
    {data && !loading && <>
      <p className="register-count" role="status">{plural(data.total, 'visit')} for {plural(data.patients, 'patient')}{filtered ? ' match these filters' : ''}.
        {' '}In this period: {plural(data.summary.admittedInPeriod, 'check-in')} and {plural(data.summary.dischargedInPeriod, 'check-out')}; {data.summary.currentlyAdmitted.toLocaleString()} patients currently at the infirmary.</p>
      <ExportBar formats={['pdf', 'csv']} rows={data.total} limits={data.exportLimits} run={(format) => registersApi.exportAdmissionRegister({ ...period, ...filters }, format)}
        description="Every visit in this list (not just this page), with visit duration. Confidential: for authorized infirmary staff only." />
      {data.rows.length ? <div className="report-table-wrap" role="region" aria-label="Patient visit register table" tabIndex={0}><table className="report-table register-table">
        <caption className="visually-hidden">Patient visit register</caption>
        <thead><tr><th scope="col">Visit number</th><th scope="col">Patient number</th><th scope="col">Patient name</th><th scope="col">Sex</th><th scope="col">Room</th>
          <th scope="col">Checked in (GMT)</th><th scope="col">Checked out (GMT)</th><th scope="col">Visit duration</th><th scope="col">Status</th></tr></thead>
        <tbody>{data.rows.map((row) => <tr key={row.admissionNumber}>
          <td className="register-id"><ReportId value={row.admissionNumber} /></td><td className="register-id"><ReportId value={row.patientNumber} /></td><th scope="row">{row.name}</th><td>{sexText(row.sex)}</td>
          <td>{row.room}</td><td>{reportDateTime(row.admittedAt)}</td><td>{row.dischargedAt ? reportDateTime(row.dischargedAt) : '—'}</td>
          <td>{row.lengthOfStay.text}{row.lengthOfStay.ongoing ? ' so far' : ''}</td><td>{row.status === 'ADMITTED' ? 'Active' : 'Completed'}</td></tr>)}</tbody>
      </table></div> : <p className="report-empty">No visits match this period and these filters.</p>}
      <Pagination pagination={data.pagination} onPage={setPage} label="Patient visit register pages" />
    </>}
  </section>
}
