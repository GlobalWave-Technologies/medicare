import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Plus, RefreshCw, Search } from 'lucide-react'
import type { BackendRole } from '../../api/auth'
import { ApiError } from '../../api/client'
import { Dialog } from '../../components/ui/Dialog'
import { LoadingRows } from '../../components/ui/LoadingRows'
import { Pagination } from '../../components/ui/Pagination'
import { useKeyedRead } from '../reports/report-utils'
import { canManageCatalog, catalogStatuses, nameProblem } from '../medications/catalog-utils'
import { adminCatalogError, catalogKinds, unconfirmed, type CatalogKind } from './catalog-kinds'
import '../medications/medications.css'
import { ComplaintNamePreview } from './ComplaintNamePreview'

type Entry = { id: string; name: string; active: boolean }
type Status = 'active' | 'inactive' | 'all'
// An administrator's catalog page (medicines or complaints): add, search, show Active / Inactive /
// All, deactivate (with confirmation) and reactivate. Nothing is deleted; past records never change.
export function CatalogAdmin({ kind, role }: { kind: CatalogKind; role: BackendRole }) {
  if (!canManageCatalog(role)) return <section className="panel catalog-workspace" aria-labelledby="catalog-restricted-title">
    <h2 id="catalog-restricted-title">Administrator access required</h2><p>{catalogKinds[kind].copy.restricted}</p>
  </section>
  return <CatalogWorkspace kind={kind} />
}

function CatalogWorkspace({ kind }: { kind: CatalogKind }) {
  const config = catalogKinds[kind], { copy } = config
  const id = useId(), nameInput = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(''), [nameError, setNameError] = useState<string | null>(null), [adding, setAdding] = useState(false)
  const [search, setSearch] = useState(''), [query, setQuery] = useState(''), [status, setStatus] = useState<Status>('active'), [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0), [notice, setNotice] = useState(''), [problem, setProblem] = useState('')
  const [confirming, setConfirming] = useState<Entry | null>(null), [working, setWorking] = useState<string | null>(null)
  useEffect(() => { const timer = setTimeout(() => { setQuery(search); setPage(1) }, 300); return () => clearTimeout(timer) }, [search])
  const request = { page, limit: 20, status, search: query }
  const { data, loading, error } = useKeyedRead(JSON.stringify([kind, request, revision]), (signal) => config.api.list(request, signal))
  const reload = () => setRevision((n) => n + 1)

  async function add(event: FormEvent) {
    event.preventDefault()
    if (adding) return
    const issue = nameProblem(name, copy.noun)
    setNameError(issue); setNotice(''); setProblem('')
    if (issue) { nameInput.current?.focus(); return }
    setAdding(true)
    try {
      const entry = await config.api.create(name)
      setName(''); setNotice(copy.added(entry.name))
      setSearch(entry.name); setQuery(entry.name); setStatus('all'); setPage(1); reload()
    } catch (caught) {
      if (caught instanceof ApiError && (caught.code === config.codes.exists || caught.code === config.codes.inactive)) {
        setNameError(adminCatalogError(config, caught)); setSearch(name.trim()); setStatus('all'); setPage(1); nameInput.current?.focus()
      } else setNameError(unconfirmed(caught) ? `Adding the ${copy.noun} could not be confirmed. Search the list for it before trying again.` : adminCatalogError(config, caught))
    } finally { setAdding(false) }
  }
  async function change(entry: Entry, active: boolean) {
    setWorking(entry.id); setNotice(''); setProblem('')
    try {
      const result = active ? await config.api.reactivate(entry.id) : await config.api.deactivate(entry.id)
      setNotice(active ? copy.reactivated(result.name) : copy.deactivated(result.name))
      setConfirming(null); reload()
    } catch (caught) {
      setProblem(unconfirmed(caught) ? `The change could not be confirmed. Refresh the list to check the ${copy.noun}’s status before trying again.` : adminCatalogError(config, caught))
      setConfirming(null)
    } finally { setWorking(null) }
  }
  const title = `${copy.noun[0]!.toUpperCase()}${copy.noun.slice(1)}`
  return <section className="panel catalog-workspace" aria-labelledby={`${id}-title`} aria-busy={loading}>
    <div className="catalog-header">
      <div><h2 id={`${id}-title`}>{copy.pageTitle}</h2>
        <p className="form-intro">{copy.pageIntro}</p></div>
    </div>
    <form className="catalog-add" noValidate onSubmit={add} aria-labelledby={`${id}-add`}>
      <h3 id={`${id}-add`}>{copy.addHeading}</h3>
      <label htmlFor={`${id}-name`}>{title} name</label>
      <div className="catalog-add-row">
        <input ref={nameInput} id={`${id}-name`} name={kind === 'medication' ? 'medicationName' : 'complaintName'} maxLength={200} autoComplete="off" placeholder={copy.placeholder} value={name}
          aria-invalid={nameError ? true : undefined} aria-describedby={`${id}-name-help${kind === 'complaint' ? ` ${id}-name-preview` : ''}${nameError ? ` ${id}-name-error` : ''}`}
          onChange={(event) => { setName(event.target.value); setNameError(null) }} disabled={adding} />
        <button className="button button-primary" disabled={adding}><Plus size={17} aria-hidden="true" />{adding ? copy.adding : copy.addButton}</button>
      </div>
      <small id={`${id}-name-help`} className="field-helper">{copy.pageHelper}</small>
      {kind === 'complaint' && <ComplaintNamePreview id={`${id}-name-preview`} name={name} onUse={(suggested) => { setName(suggested); setNameError(null); nameInput.current?.focus() }} />}
      {nameError && <span id={`${id}-name-error`} className="field-error" role="alert">{nameError}</span>}
    </form>
    {notice && <p role="status" className="notice">{notice}</p>}
    {problem && <p role="alert" className="catalog-problem">{problem}</p>}
    <div className="catalog-tools">
      <label className="catalog-search"><Search size={17} aria-hidden="true" />
        <input aria-label={copy.searchLabel} maxLength={100} placeholder={copy.searchLabel} value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      <div role="group" aria-label={`Show ${copy.nounPlural}`} className="report-segments">
        {catalogStatuses.map(([value, label]) => <button key={value} type="button" aria-pressed={status === value} onClick={() => { setStatus(value); setPage(1) }}>{label}</button>)}
      </div>
      <button type="button" className="button button-ghost" disabled={loading} onClick={reload}><RefreshCw size={17} aria-hidden="true" />Refresh list</button>
    </div>
    {loading && <LoadingRows label={copy.loading} rows={4} />}
    {error !== undefined && <div role="alert" className="catalog-problem"><p>{adminCatalogError(config, error)}</p><button type="button" className="button button-ghost" onClick={reload}>Try again</button></div>}
    {data && !loading && (data.items.length ? <ul className="catalog-list" aria-label={copy.listLabel}>{data.items.map((entry) =>
      <li key={entry.id} className="catalog-item">
        <span className="catalog-name">{entry.name}</span>
        <span className={`status ${entry.active ? 'catalog-active' : 'catalog-inactive'}`}>{entry.active ? 'Active' : 'Inactive'}</span>
        {entry.active
          ? <button type="button" className="button button-ghost" aria-label={`Deactivate ${entry.name}`} disabled={working !== null} onClick={() => setConfirming(entry)}>Deactivate</button>
          : <button type="button" className="button button-ghost" aria-label={`Reactivate ${entry.name}`} disabled={working !== null} onClick={() => void change(entry, true)}>
            {working === entry.id ? 'Reactivating…' : 'Reactivate'}</button>}
      </li>)}</ul>
      : <p className="clinical-empty">{query ? `No ${status === 'all' ? '' : `${status} `}${copy.nounPlural} match “${query}”.` : status === 'inactive' ? copy.noneInactive : copy.emptyList}</p>)}
    {data && <Pagination label={copy.pagesLabel} pagination={data.pagination} onPage={setPage} />}
    {confirming && <Dialog title={`Deactivate ${copy.noun}`} kind="catalog" size="compact" busy={working !== null} closeLabel="Close deactivate dialog" describedBy={`${id}-deactivate`}
      onClose={() => setConfirming(null)}>
      <div className="catalog-confirm">
        <p id={`${id}-deactivate`}><strong>{confirming.name}</strong> {copy.confirm}</p>
        <div className="modal-footer"><button type="button" className="button button-ghost" disabled={working !== null} onClick={() => setConfirming(null)}>Cancel</button>
          <button type="button" className="button button-danger" disabled={working !== null} onClick={() => void change(confirming, false)}>{working ? 'Deactivating…' : 'Deactivate'}</button></div>
      </div>
    </Dialog>}
  </section>
}
