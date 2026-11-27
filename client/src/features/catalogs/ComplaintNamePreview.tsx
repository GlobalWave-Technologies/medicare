import './complaint-name.css'
import { tidyMedicineName as tidy } from '../medications/catalog-utils'
import { suggestedComplaintName } from './complaint-name'

// Shows exactly what will be saved and, when it differs from the catalog's style, offers the suggestion.
export function ComplaintNamePreview({ id, name, onUse }: { id: string; name: string; onUse: (name: string) => void }) {
  const saved = tidy(name)
  if (!saved) return null
  const suggestion = suggestedComplaintName(saved)
  return <div id={id} className="complaint-name-preview" aria-live="polite">
    <p>Will be saved as <strong>“{saved}”</strong>.</p>
    {suggestion !== saved && <p>Catalog complaints are capitalised word by word. Abbreviations stay as typed.{' '}
      <button type="button" className="button button-ghost complaint-name-suggestion" onClick={() => onUse(suggestion)}>Use “{suggestion}”</button></p>}
  </div>
}
