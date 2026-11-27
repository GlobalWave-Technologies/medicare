import { useEffect, useRef, useState } from 'react'
import { ApiError, authErrorMessage } from '../../api/client'

export type DownloadedFile = { blob: Blob; fileName: string }
export type FileFormat = 'pdf' | 'csv'

// A report file from the API, handed to the browser to save. One download at a time (a second click
// while one is being prepared does nothing); the file's memory is released on the next download or
// when the page is left. Nothing is stored on the device beyond the user's own download.
export function useFileDownload() {
  const [busy, setBusy] = useState<string | null>(null), [error, setError] = useState<{ value: unknown; format?: FileFormat }>(), [saved, setSaved] = useState('')
  const pending = useRef(false), fileUrl = useRef<string | null>(null)
  const release = () => { if (fileUrl.current) URL.revokeObjectURL(fileUrl.current); fileUrl.current = null }
  useEffect(() => release, [])
  async function start(key: string, fetchFile: () => Promise<DownloadedFile>, format?: FileFormat) {
    if (pending.current) return
    pending.current = true; setBusy(key); setError(undefined); setSaved('')
    try {
      const { blob, fileName } = await fetchFile()
      release()
      const url = URL.createObjectURL(blob), link = document.createElement('a')
      fileUrl.current = url
      link.href = url; link.download = fileName; link.hidden = true
      document.body.append(link); link.click(); link.remove()
      setSaved(`${fileName} is ready in your downloads.`)
    } catch (caught) { setError({ value: caught, format }) }
    finally { pending.current = false; setBusy(null) }
  }
  return { busy, saved, error: error?.value, errorMessage: error === undefined ? '' : downloadErrorMessage(error.value, error.format), start }
}

const formatName = { pdf: 'a PDF', csv: 'a CSV file' } as const
const count = (value: number) => value.toLocaleString()
// Plain, actionable messages; never a server's raw text.
export function downloadErrorMessage(error: unknown, format?: FileFormat) {
  if (error instanceof ApiError) {
    const rows = error.details?.rows, limit = error.details?.limit
    if (error.code === 'REPORT_TOO_LARGE' && rows !== undefined && limit !== undefined) {
      return `This report has ${count(rows)} rows, more than ${format ? formatName[format] : 'one download'} can hold (${count(limit)}). Narrow the filters, for example choose a shorter period${format === 'pdf' ? ' or download the CSV' : ''}, then try again.`
    }
    if (error.code === 'RECORD_NOT_FINALIZED') return 'Only finalized clinical records can be exported. Drafts are never exported.'
    if (error.code === 'PASSWORD_CHANGE_REQUIRED' || error.status === 401) return authErrorMessage(error)
    if (error.status === 403) return 'You don’t have access to this report.'
    if (error.status === 404) return 'This record could not be found. Refresh the page and try again.'
  }
  return 'The report could not be generated. Try again.'
}
