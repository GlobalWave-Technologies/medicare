import { useEffect, useState } from 'react'

type Option = { id: string; name: string }
type State = { items?: Option[]; error?: unknown }
const byName = (a: Option, b: Option) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id)
const withOption = (items: Option[], option: Option) => items.some((item) => item.id === option.id) ? items : [...items, option].sort(byName)
// A catalog's active entries, loaded once while a clinical record editor is open (never stored in
// the browser). An entry just added (or found) is offered at once; the list is then reloaded quietly,
// without interrupting the editor, to pick up anything colleagues added meanwhile.
export function useCatalogOptions(load: (signal?: AbortSignal) => Promise<{ items: Option[] }>) {
  const [state, setState] = useState<State>({}), [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal).then(({ items }) => { if (!controller.signal.aborted) setState({ items }) },
      (error: unknown) => { if (!controller.signal.aborted) setState({ error }) })
    return () => controller.abort()
  }, [attempt, load])
  return { ...state, retry: () => { setState({}); setAttempt((n) => n + 1) },
    include: (option: Option) => {
      setState((current) => ({ items: withOption(current.items ?? [], option) }))
      load().then(({ items }) => setState({ items: withOption(items, option) }), () => undefined)
    } }
}
