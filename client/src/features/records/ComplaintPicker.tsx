import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Plus, Search, X } from 'lucide-react'
import type { ComplaintOption } from '../../api/complaints'
import { CatalogAddDialog } from '../catalogs/CatalogAddDialog'
import { ClinicalFeedback } from './ClinicalFeedback'

// A complaint on the record being written: chosen from the catalog (complaintId), or typed before the
// catalog existed (complaintId null, kept as recorded until the Medical Officer removes it).
export type SelectedComplaint = { key: number; complaintId: string | null; name: string }
type Catalog = { items?: ComplaintOption[]; error?: unknown; retry: () => void; include: (option: ComplaintOption) => void }
type Props = { catalog: Catalog; selected: SelectedComplaint[]; nextKey: () => number; onChange: (selected: SelectedComplaint[]) => void
  canAddToCatalog: boolean; disabled?: boolean }

const tidy = (value: string) => value.replace(/\s+/g, ' ').trim()
// Several presenting complaints per record, each chosen from the complaint list (an ARIA combobox
// with a listbox popup). Typing never records a complaint by itself: only choosing an entry from the
// list (or adding a missing one to the catalog) does. Already-chosen complaints are not offered again.
export function ComplaintPicker({ catalog, selected, nextKey, onChange, canAddToCatalog, disabled }: Props) {
  const id = useId(), listId = `${id}-list`, input = useRef<HTMLInputElement>(null), emptyRef = useRef<HTMLDivElement>(null), listRef = useRef<HTMLUListElement>(null)
  const [query, setQuery] = useState(''), [open, setOpen] = useState(false), [active, setActive] = useState(0)
  const [announcement, setAnnouncement] = useState(''), [adding, setAdding] = useState<string | null>(null)
  const typed = tidy(query), needle = typed.toLowerCase()
  const chosen = new Set(selected.flatMap((item) => item.complaintId ? [item.complaintId] : []))
  const available = (catalog.items ?? []).filter((option) => !chosen.has(option.id))
  const matches = needle ? available.filter((option) => option.name.toLowerCase().includes(needle)) : available
  // Text that matches a complaint already on the record is not "missing": say so, and offer no add.
  const chosenMatches = needle ? selected.filter((item) => item.name.toLowerCase().includes(needle)) : []
  const alreadyChosen = !matches.length && chosenMatches.length > 0
  const noMatch = Boolean(needle) && !matches.length && !alreadyChosen && Boolean(catalog.items)
  const current = open && matches.length ? Math.min(active, matches.length - 1) : -1
  const optionId = (index: number) => `${listId}-${index}`
  useEffect(() => { if (noMatch) emptyRef.current?.scrollIntoView?.({ block: 'nearest' }) }, [noMatch])
  // On a small screen the list can open below the visible part of the form: bring it into view
  // (the form's scroll padding keeps it clear of the pinned footer).
  const showing = open && matches.length > 0
  useEffect(() => { if (showing) listRef.current?.scrollIntoView?.({ block: 'nearest' }) }, [showing])
  // Back to the search field after the add dialog closes: this runs after the dialog has handed focus
  // back (React cleans up a removed component before running new effects), so it wins.
  const [refocus, setRefocus] = useState(0)
  useEffect(() => { if (refocus) input.current?.focus() }, [refocus])

  function choose(option: ComplaintOption) {
    onChange([...selected, { key: nextKey(), complaintId: option.id, name: option.name }])
    // The list closes after each choice; typing the next complaint opens it again.
    setQuery(''); setActive(0); setOpen(false)
    setAnnouncement(`${option.name} added. ${selected.length + 1} ${selected.length + 1 === 1 ? 'complaint' : 'complaints'} selected.`)
  }
  function remove(item: SelectedComplaint) {
    const rest = selected.filter((value) => value.key !== item.key)
    onChange(rest)
    setAnnouncement(`${item.name} removed. ${rest.length} ${rest.length === 1 ? 'complaint' : 'complaints'} selected.`)
    // Focus moves to the search before the removed chip's button disappears.
    input.current?.focus()
  }
  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) { setOpen(true); setActive(event.key === 'ArrowDown' ? 0 : Math.max(matches.length - 1, 0)); return }
      setActive((index) => event.key === 'ArrowDown' ? Math.min(index + 1, matches.length - 1) : Math.max(index - 1, 0))
    } else if (event.key === 'Home' && open) { event.preventDefault(); setActive(0) }
    else if (event.key === 'End' && open) { event.preventDefault(); setActive(Math.max(matches.length - 1, 0)) }
    else if (event.key === 'Enter') {
      // Enter chooses the highlighted complaint and never submits the record from here.
      event.preventDefault()
      if (current >= 0) choose(matches[current]!)
    } else if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); setOpen(false) }
  }
  const status = !open ? '' : matches.length
    ? `${matches.length} ${matches.length === 1 ? 'complaint' : 'complaints'} found. Use the up and down arrow keys to choose.`
    : noMatch ? `No complaints match “${typed}”.${canAddToCatalog ? ` To add it, use Add “${typed}” to catalog after this field.` : ''}`
    : alreadyChosen ? `Already chosen for this record: ${chosenMatches.map((item) => item.name).join(', ')}.` : ''
  const legacy = selected.filter((item) => !item.complaintId)

  return <div className="complaint-picker">
    {selected.length ? <ul className="complaint-chips" aria-label="Selected complaints">
      {selected.map((item) => <li key={item.key} className={`complaint-chip${item.complaintId ? '' : ' is-legacy'}`}>
        <span>{item.name}</span>
        <button type="button" className="complaint-chip-remove" aria-label={`Remove ${item.name}`} disabled={disabled} onClick={() => remove(item)}><X size={15} aria-hidden="true" /></button>
      </li>)}
    </ul> : <p className="clinical-empty complaint-none">No complaints chosen yet.</p>}
    {legacy.length > 0 && <p className="medication-order-flag">Typed before the complaint list: {legacy.map((item) => `“${item.name}”`).join(', ')}. To change this record’s complaints, remove {legacy.length === 1 ? 'it' : 'them'} and choose from the list.</p>}
    <label htmlFor={`${id}-search`} className="complaint-search-label">Add a complaint</label>
    {catalog.error !== undefined ? <><ClinicalFeedback error={catalog.error} /><button type="button" className="button button-ghost" onClick={catalog.retry}>Retry loading the complaint list</button></>
      : !catalog.items ? <p role="status" className="loading-note">Loading the complaint list…</p>
      : <div className="medication-picker complaint-combobox">
        <div className="medication-picker-field">
          <Search size={16} aria-hidden="true" />
          <input ref={input} id={`${id}-search`} name="complaint-search" type="text" role="combobox" autoComplete="off" spellCheck={false} disabled={disabled}
            value={query} placeholder="Search complaints…" aria-autocomplete="list" aria-expanded={open} aria-controls={listId}
            aria-activedescendant={current >= 0 ? optionId(current) : undefined} aria-describedby={`${id}-help ${id}-status`}
            onChange={(event) => { setQuery(event.target.value); setActive(0); setOpen(true) }}
            onClick={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={keyDown} />
        </div>
        <ul ref={listRef} id={listId} role="listbox" aria-label="Complaints" className="medication-picker-list" hidden={!showing}>
          {open && matches.map((option, index) => <li key={option.id} id={optionId(index)} role="option" aria-selected={index === current}
            className={index === current ? 'is-active' : undefined}
            // Choosing with the pointer keeps focus in the field, ready for the next complaint.
            onMouseDown={(event) => { event.preventDefault(); choose(option) }} onMouseMove={() => setActive(index)}><span>{option.name}</span></li>)}
        </ul>
        {noMatch && <div ref={emptyRef} className="medication-picker-empty">
          <p>No complaints match “{typed}”. {canAddToCatalog ? 'Check the spelling, or add it to the catalog.' : 'Check the spelling.'}</p>
          {canAddToCatalog && <button type="button" className="button button-ghost medication-add-catalog" disabled={disabled}
            onMouseDown={(event) => event.preventDefault()} onClick={() => setAdding(typed)}><Plus size={17} aria-hidden="true" /><span>Add “{typed}” to catalog</span></button>}
        </div>}
        {alreadyChosen && <p className="field-helper">Already chosen for this record: {chosenMatches.map((item) => item.name).join(', ')}.</p>}
      </div>}
    <span id={`${id}-help`} className="field-helper">Type part of a complaint, then choose it from the list. Choose as many as apply.</span>
    <span id={`${id}-status`} className="visually-hidden" role="status" aria-live="polite">{status || announcement}</span>
    {adding !== null && <CatalogAddDialog kind="complaint" initialName={adding} onClose={() => setAdding(null)} onChosen={(option, added) => {
      catalog.include(option)
      setAdding(null)
      if (!chosen.has(option.id)) choose(option)
      setAnnouncement(added ? `${option.name} was added to the catalog and selected.` : `${option.name} was already in the catalog and is now selected.`)
      setRefocus((count) => count + 1)
    }} />}
  </div>
}
