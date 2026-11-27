import { useId, useState } from 'react'
import './clinical-reports.css'
import '../reports/reports.css'
import { FileDown } from 'lucide-react'
import { ApiError } from '../../api/client'
import { clinicalReportsApi } from '../../api/clinical-reports'
import { Dialog } from '../../components/ui/Dialog'
import { useFileDownload, type DownloadedFile } from '../../components/ui/useFileDownload'
import { customRange, isRangeProblem, presetRange, type RangePreset } from '../reports/report-time'

// Individual clinical reports (Medical Officers only; the server refuses everyone else): one finalized
// record, an admission's finalized records, or a patient's finalized records written in a period. The
// PDF is confidential clinical documentation; its file name holds no patient name or diagnosis.
function ExportButton({ label, run }: { label: string; run: () => Promise<DownloadedFile> }) {
  const download = useFileDownload(), busy = download.busy !== null
  return <span className="clinical-export">
    <button type="button" className="button button-ghost" disabled={busy} onClick={() => void download.start('pdf', run, 'pdf')}>
      <FileDown size={17} aria-hidden="true" />{busy ? 'Preparing report…' : label}</button>
    <span className="clinical-export-status" role="status">{download.busy ? 'Preparing report…' : download.saved}</span>
    {download.errorMessage && <span role="alert" className="clinical-export-error">{download.errorMessage}
      {download.error instanceof ApiError && download.error.status >= 500 && download.error.requestId && <small> Support reference: {download.error.requestId}</small>}</span>}
  </span>
}
export const RecordExportButton = ({ encounterId }: { encounterId: string }) =>
  <ExportButton label="Export PDF" run={() => clinicalReportsApi.exportRecord(encounterId)} />
export const AdmissionExportButton = ({ admissionId }: { admissionId: string }) =>
  <ExportButton label="Export admission report" run={() => clinicalReportsApi.exportAdmission(admissionId)} />

type Preset = RangePreset | 'custom'
const presets: [Preset, string][] = [['last30', 'Last 30 days'], ['last90', 'Last 90 days'], ['month', 'This month'], ['custom', 'Custom dates (up to 366 days)']]
// A patient's finalized records for a chosen period, as one PDF grouped by admission.
export function HistoryExportDialog({ patientId, onClose }: { patientId: string; onClose: () => void }) {
  const id = useId(), download = useFileDownload()
  const [preset, setPreset] = useState<Preset>('last90'), [fromDate, setFrom] = useState(''), [toDate, setTo] = useState('')
  const [problem, setProblem] = useState<{ field: 'from' | 'to'; message: string }>()
  function start() {
    const range = preset === 'custom' ? customRange(fromDate, toDate) : presetRange(preset, Date.now())
    if (isRangeProblem(range)) { setProblem(range); document.querySelector<HTMLInputElement>(`[name="${range.field === 'from' ? 'historyFrom' : 'historyTo'}"]`)?.focus(); return }
    setProblem(undefined)
    void download.start('pdf', () => clinicalReportsApi.exportHistory(patientId, range), 'pdf')
  }
  return <Dialog title="Export clinical history" size="compact" busy={download.busy !== null} onClose={onClose} closeLabel="Close clinical history export" describedBy={`${id}-intro`}>
    <div className="history-export">
      <p id={`${id}-intro`}>A PDF of this patient’s finalized clinical records written in the period, grouped by admission, with amendments. Drafts are not included. Dates are Ghana calendar dates (GMT).</p>
      <label className="report-field">Period<select name="historyPeriod" value={preset} onChange={(event) => { setPreset(event.target.value as Preset); setProblem(undefined) }}>
        {presets.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      {preset === 'custom' && <div className="history-dates">
        <label className="report-field">From<input type="date" name="historyFrom" value={fromDate} aria-invalid={problem?.field === 'from'} aria-describedby={problem ? `${id}-problem` : undefined}
          onChange={(event) => { setFrom(event.target.value); setProblem(undefined) }} /></label>
        <label className="report-field">To (inclusive)<input type="date" name="historyTo" value={toDate} aria-invalid={problem?.field === 'to'} aria-describedby={problem ? `${id}-problem` : undefined}
          onChange={(event) => { setTo(event.target.value); setProblem(undefined) }} /></label>
      </div>}
      {problem && <p id={`${id}-problem`} role="alert" className="report-field-error">{problem.message}</p>}
      <p className="history-export-status" role="status">{download.busy ? 'Preparing report…' : download.saved}</p>
      {download.errorMessage && <p role="alert" className="report-error">{download.errorMessage}
        {download.error instanceof ApiError && download.error.status >= 500 && download.error.requestId && <small> Support reference: {download.error.requestId}</small>}</p>}
      <div className="modal-footer">
        <button type="button" className="button button-ghost" disabled={download.busy !== null} onClick={onClose}>Close</button>
        <button type="button" className="button button-primary" disabled={download.busy !== null} onClick={start}><FileDown size={17} aria-hidden="true" />
          {download.busy ? 'Preparing report…' : 'Download PDF'}</button>
      </div>
    </div>
  </Dialog>
}
