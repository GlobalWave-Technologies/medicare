import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { ApiError } from '../../api/client'
import { Dialog } from '../../components/ui/Dialog'
import { nameProblem, sameMedicineName as sameName } from '../medications/catalog-utils'
import { addCatalogError, catalogKinds, type CatalogKind } from './catalog-kinds'
import { ComplaintNamePreview } from './ComplaintNamePreview'

export type CatalogOption = { id: string; name: string }
type Props = { kind: CatalogKind; initialName: string; onClose: () => void; onChosen: (option: CatalogOption, added: boolean) => void }
// Adds an entry missing from a catalog (a medicine or a complaint) while a Medical Officer writes a
// clinical record. It opens on top of the record dialog, outside the record's form, so nothing typed
// in the record is touched; only the name is sent. Deactivating and reactivating stay with administrators.
export function CatalogAddDialog({ kind, initialName, onClose, onChosen }: Props) {
  const config = catalogKinds[kind], { copy } = config
  const id = useId(), input = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(initialName), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false)
  const [existing, setExisting] = useState<CatalogOption | null>(null)
  useEffect(() => { input.current?.focus() }, [])
  async function save(event: FormEvent) {
    // The dialog is rendered outside the record's form, but React still passes events up to it.
    event.preventDefault(); event.stopPropagation()
    if (busy) return
    const problem = nameProblem(name, copy.noun)
    setError(problem); setExisting(null)
    if (problem) { input.current?.focus(); return }
    setBusy(true)
    try {
      const entry = await config.api.create(name)
      onChosen({ id: entry.id, name: entry.name }, true)
      return
    } catch (caught) {
      setError(addCatalogError(config, caught))
      // An active entry of the same name (perhaps just added by a colleague) can be chosen instead.
      if (caught instanceof ApiError && caught.code === config.codes.exists) {
        setExisting(await config.api.options().then(({ items }) => items.find((item) => sameName(item.name, name)) ?? null, () => null))
      }
    }
    setBusy(false)
    requestAnimationFrame(() => input.current?.focus())
  }
  return createPortal(<Dialog title={copy.addTitle} kind={`${kind}-add`} size="compact" busy={busy} onClose={onClose}
    closeLabel={copy.closeLabel} describedBy={`${id}-intro`}>
    <form className={`${kind}-add-form catalog-add-form`} noValidate onSubmit={save}>
      <p id={`${id}-intro`} className="modal-lead">{copy.intro}</p>
      <label htmlFor={`${id}-name`}>{copy.nameLabel}</label>
      <input ref={input} id={`${id}-name`} name={copy.inputName} maxLength={200} autoComplete="off" readOnly={busy} value={name} aria-required="true"
        aria-invalid={error ? true : undefined} aria-describedby={`${id}-help${kind === 'complaint' ? ` ${id}-preview` : ''}${error ? ` ${id}-error` : ''}`}
        onChange={(event) => { setName(event.target.value); setError(null); setExisting(null) }} />
      <small id={`${id}-help`} className="field-helper">{copy.helper}</small>
      {kind === 'complaint' && <ComplaintNamePreview id={`${id}-preview`} name={name} onUse={(suggested) => { setName(suggested); setError(null); setExisting(null); input.current?.focus() }} />}
      {error && <p id={`${id}-error`} className="field-error" role="alert">{error}</p>}
      {existing && <button type="button" className={`button button-ghost ${kind}-use-existing catalog-use-existing`} onClick={() => onChosen(existing, false)}>Use {existing.name}</button>}
      <div className="modal-footer">
        <button type="button" className="button button-ghost" disabled={busy} onClick={onClose}>Cancel</button>
        <button className="button button-primary" disabled={busy}>{busy ? copy.saving : copy.save}</button>
      </div>
    </form>
  </Dialog>, document.body)
}
