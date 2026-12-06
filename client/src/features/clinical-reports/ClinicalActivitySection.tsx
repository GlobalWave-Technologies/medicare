import { useId, useState, type FormEvent } from 'react'
import { LoadingRows } from '../../components/ui/LoadingRows'
import { Pagination } from '../../components/ui/Pagination'
import { clinicalReportsApi, type ClinicalActivityFilters } from '../../api/clinical-reports'
import { ExportBar } from '../reports/ExportBar'
import { ReportFeedback, SectionHead } from '../reports/ReportParts'
import { plural, useKeyedRead } from '../reports/report-utils'
import { reportDateTime, sexText } from '../report-registers/register-format'
import { ReportId } from '../report-registers/ReportId'
import '../report-registers/registers.css'

type Period = { from: string; to: string }
const LIMIT = 25
const list = (items: string[]) => items.length ? items.join('; ') : '—'

// The clinical activity register (Medical Officers only): finalized records written in the period,
// everyone's or the Medical Officer's own, with a short summary. Narrative notes, history, plans and
// medication instructions are never listed or downloaded here; individual records are exported as
// PDFs from the patient's medical record.
export function ClinicalActivitySection({ period }: { period: Period }) {
  const id = useId()
  const [draft, setDraft] = useState<{ clinician: 'all' | 'mine'; search: string }>({ clinician: 'all', search: '' })
  const [filters, setFilters] = useState<ClinicalActivityFilters>({ clinician: 'all' })
  const key = JSON.stringify([period, filters]), [paging, setPaging] = useState({ key, page: 1 }), page = paging.key === key ? paging.page : 1
  const [revision, setRevision] = useState(0)
  const query = { ...period, ...filters, page, limit: LIMIT }
  const { data, loading, error } = useKeyedRead(JSON.stringify([query, revision]), (signal) => clinicalReportsApi.activity(query, signal))
  function apply(event: FormEvent) { event.preventDefault(); setFilters({ clinician: draft.clinician, search: draft.search.trim() || undefined }) }
  return <section className="report-section register-section" aria-labelledby={`${id}-title`} aria-busy={loading}>
    <SectionHead id={`${id}-title`} title="Finalized clinical records"><p>Finalized clinical records written in the period. Drafts are never included. To export a patient’s full clinical report, open their medical record.</p></SectionHead>
    <form className="register-filters" onSubmit={apply} aria-label="Clinical activity filters">
      <label className="report-field">Records<select name="activityClinician" value={draft.clinician} onChange={(event) => setDraft({ ...draft, clinician: event.target.value as 'all' | 'mine' })}>
        <option value="all">All Medical Officers</option><option value="mine">My records</option></select></label>
      <label className="report-field register-search">Patient name, number or record reference<input name="activitySearch" type="search" maxLength={100} autoComplete="off"
        value={draft.search} onChange={(event) => setDraft({ ...draft, search: event.target.value })} /></label>
      <div className="register-filter-actions"><button className="button button-ghost">Apply filters</button></div>
    </form>
    {loading && <LoadingRows label="Loading clinical activity…" />}
    {error !== undefined && <ReportFeedback error={error} onRetry={() => setRevision((n) => n + 1)} />}
    {data && !loading && <>
      <p className="register-count" role="status">{plural(data.total, 'finalized record')} in this period{filters.clinician === 'mine' || filters.search ? ' matching these filters' : ''}.</p>
      <ExportBar formats={['csv']} rows={data.total} limits={data.exportLimits} run={() => clinicalReportsApi.exportActivity({ ...period, ...filters })}
        description="A CSV summary of every record in this list: patient, Medical Officer, complaints, diagnoses and medicines prescribed. No clinical notes. Contains confidential patient medical information." />
      {data.rows.length ? <div className="report-table-wrap" role="region" aria-label="Clinical activity table" tabIndex={0}><table className="report-table register-table">
        <caption className="visually-hidden">Clinical activity</caption>
        <thead><tr><th scope="col">Record</th><th scope="col">Written (GMT)</th><th scope="col">Patient</th><th scope="col">Sex</th><th scope="col">Age at record</th>
          <th scope="col">Visit number</th><th scope="col">Medical Officer</th><th scope="col">Complaints</th><th scope="col">Diagnoses</th><th scope="col">Medicines</th></tr></thead>
        <tbody>{data.rows.map((row) => <tr key={row.reference}>
          <td className="register-id"><ReportId value={row.reference} />{row.amendments > 0 && <small> ({plural(row.amendments, 'amendment')})</small>}</td><td>{reportDateTime(row.occurredAt)}</td>
          <th scope="row">{row.patientName}<small className="register-id"><ReportId value={row.patientNumber} /></small></th><td>{sexText(row.sex)}</td><td>{row.age}</td>
          <td>{row.admissionNumber ?? '—'}</td><td>{row.clinician}</td><td>{list(row.complaints)}</td><td>{list(row.diagnoses)}</td><td>{list(row.medicines)}</td></tr>)}</tbody>
      </table></div> : <p className="report-empty">No finalized clinical records were written in this period{filters.clinician === 'mine' || filters.search ? ' matching these filters' : ''}.</p>}
      <Pagination pagination={data.pagination} onPage={(next) => setPaging({ key, page: next })} label="Clinical activity pages" />
    </>}
  </section>
}
