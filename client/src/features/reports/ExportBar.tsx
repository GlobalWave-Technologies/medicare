import { useId, type ReactNode } from 'react'
import { FileDown, FileSpreadsheet } from 'lucide-react'
import { ApiError } from '../../api/client'
import { useFileDownload, type DownloadedFile, type FileFormat } from '../../components/ui/useFileDownload'

const labels: Record<FileFormat, string> = { pdf: 'PDF', csv: 'CSV' }
// Downloads of the report on screen, with the same period and filters. One at a time: while a file is
// being prepared the buttons are disabled and "Preparing report…" is announced. When a report has more
// rows than a format can hold, that format is unavailable and the reason is shown without a request.
export function ExportBar({ description, formats, run, rows, limits }: {
  description: ReactNode
  formats: readonly FileFormat[]
  run: (format: FileFormat) => Promise<DownloadedFile>
  rows?: number
  limits?: Partial<Record<FileFormat, number>>
}) {
  const id = useId(), download = useFileDownload()
  const tooMany = (format: FileFormat) => rows !== undefined && limits?.[format] !== undefined && rows > limits[format]!
  const blocked = formats.filter(tooMany)
  return <div className="report-export" aria-labelledby={`${id}-title`}>
    <div>
      <h2 id={`${id}-title`}>Download this report</h2>
      <p>{description}</p>
      {blocked.length > 0 && <p id={`${id}-limit`} className="report-export-limit">
        {blocked.map((format) => `${labels[format]} downloads hold up to ${limits![format]!.toLocaleString()} rows`).join('; ')}: this report has {rows!.toLocaleString()}.
        Narrow the filters{blocked.length < formats.length ? ' or use the other format' : ''}.</p>}
    </div>
    <div className="report-export-actions">
      {formats.map((format, index) => <button key={format} type="button" className={`button ${index === 0 ? 'button-primary' : 'button-ghost'}`}
        disabled={download.busy !== null || tooMany(format)} aria-describedby={tooMany(format) ? `${id}-limit` : undefined}
        onClick={() => void download.start(format, () => run(format), format)}>
        {format === 'pdf' ? <FileDown size={17} aria-hidden="true" /> : <FileSpreadsheet size={17} aria-hidden="true" />}
        {download.busy === format ? `Preparing ${labels[format]}…` : `Download ${labels[format]}`}</button>)}
    </div>
    <p className="report-export-status" role="status">{download.busy ? 'Preparing report…' : download.saved}</p>
    {download.errorMessage && <div role="alert" className="report-error">{download.errorMessage}
      {download.error instanceof ApiError && download.error.status >= 500 && download.error.requestId && <small>Support reference: {download.error.requestId}</small>}</div>}
  </div>
}
