import { useState } from 'react'
import { BedDouble, FileText } from 'lucide-react'
import type { AdmissionSummary } from '../../api/admissions'
import type { BackendRole } from '../../api/auth'
import { ApiError } from '../../api/client'
import type { Patient } from '../../api/patients'
import { LoadingRows } from '../../components/ui/LoadingRows'
import { staffName } from '../../lib/people'
import { displayTime } from '../../lib/time'
import { AdmitDialog, ChangeRoomDialog, DischargeDialog } from './AdmissionDialogs'
import { admissionError, canDischarge, canOpenMedicalRecord } from './admission-utils'
import { useAdmissions } from './useAdmissions'
import './admissions.css'

type Props = {
  patient: Patient; role: BackendRole; autoAdmit?: boolean; onChanged: (message: string) => void
  onOpenRecord?: (admission: AdmissionSummary) => void; onView: (admissionId: string) => void
}
// The patient record's visit section: the active visit with its actions, or check-in options,
// followed by every completed visit.
export function PatientAdmissions({ patient, role, autoAdmit = false, onChanged, onOpenRecord, onView }: Props) {
  const [revision, setRevision] = useState(0)
  const { data, loading, error } = useAdmissions({ patientId: patient.id, limit: 50 }, revision)
  const [dialog, setDialog] = useState<'admit' | 'room' | 'discharge' | null>(autoAdmit && !patient.currentAdmission && !patient.archivedAt ? 'admit' : null)
  const current = data?.items.find((item) => item.status === 'ADMITTED')
  const previous = data?.items.filter((item) => item.status === 'DISCHARGED') ?? []
  const saved = (message: string) => { setRevision((n) => n + 1); onChanged(message) }
  const clinical = canOpenMedicalRecord(role) && onOpenRecord
  return <>
    <section className="admission-section" aria-labelledby="current-admission-title">
      <h3 id="current-admission-title">Current visit</h3>
      {loading ? <LoadingRows label="Loading patient visits…" rows={1} />
        : error !== undefined ? <div role="alert" className="admission-error"><p>{admissionError(error)}</p>
          {error instanceof ApiError && error.requestId && <small>Support reference: {error.requestId}</small>}
          <button type="button" className="button button-ghost" onClick={() => setRevision((n) => n + 1)}>Try again</button></div>
        : current ? <div className="admission-current">
          <div className="patient-actions admission-actions">
            {clinical && <button type="button" className="button button-primary" onClick={() => onOpenRecord(current)}><FileText size={17} aria-hidden="true" />Open medical record</button>}
            <button type="button" className="button button-ghost" onClick={() => setDialog('room')}>Change room</button>
            <button type="button" className="button button-ghost" onClick={() => onView(current.id)}>View visit</button>
            {canDischarge(role) && <button type="button" className="button button-danger-quiet admission-actions-end" onClick={() => setDialog('discharge')}>Check Out Patient</button>}
          </div>
          <dl className="patient-demographics admission-facts">
            <div><dt>Room</dt><dd className="admission-room">{current.roomNumber}</dd></div>
            <div><dt>Checked in</dt><dd>{displayTime(current.admittedAt)}</dd></div>
            <div><dt>Checked in by</dt><dd>{staffName(current.admittedBy)}</dd></div>
            <div><dt>Visit number</dt><dd><span className="record-id">{current.admissionNumber}</span></dd></div>
          </dl>
        </div>
        : <div className="admission-none">
          <p><span className="status admission-none-status">Not currently at infirmary</span></p>
          {patient.archivedAt ? <p className="callout tone-neutral">This patient record is archived. Reactivate it before checking in the patient.</p>
            : <button type="button" className="button button-primary" onClick={() => setDialog('admit')}><BedDouble size={17} aria-hidden="true" />Check In Patient</button>}
        </div>}
    </section>
    <section className="admission-section" aria-labelledby="previous-admissions-title">
      <h3 id="previous-admissions-title">Visit History</h3>
      {data && (previous.length ? <table className="patient-table admission-table" aria-label="Visit history">
        <thead><tr><th scope="col">Visit number</th><th scope="col">Checked in</th><th scope="col">Checked out</th><th scope="col">Last room</th><th scope="col">Status</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
        <tbody>{previous.map((item) => <tr key={item.id}>
          <td data-label="Visit number"><span className="record-id">{item.admissionNumber}</span></td>
          <td data-label="Checked in">{displayTime(item.admittedAt)}</td>
          <td data-label="Checked out">{item.dischargedAt ? displayTime(item.dischargedAt) : 'Not recorded'}</td>
          <td data-label="Last room">{item.roomNumber}</td>
          <td data-label="Status"><span className="status admission-discharged">Completed</span></td>
          <td className="admission-row-actions"><button type="button" className="button button-ghost" onClick={() => onView(item.id)}>View visit<span className="visually-hidden"> {item.admissionNumber}</span></button></td>
        </tr>)}</tbody>
      </table> : <p className="admission-empty">No previous visits.</p>)}
    </section>
    {dialog === 'admit' && <AdmitDialog patient={patient} intro={autoAdmit ? 'Patient registered. Now record the check-in.' : undefined} onClose={() => setDialog(null)}
      onAdmitted={(admission) => saved(`Patient checked in to ${admission.roomNumber}.`)} onOpenCurrent={() => setRevision((n) => n + 1)} />}
    {dialog === 'room' && current && <ChangeRoomDialog admission={current} onClose={() => setDialog(null)} onSaved={(admission) => saved(`Room changed to ${admission.roomNumber}.`)} />}
    {dialog === 'discharge' && current && <DischargeDialog admission={current} onClose={() => setDialog(null)} onSaved={() => saved('Patient checked out. Their visit history and clinical records remain available.')}
      onOpenRecord={clinical ? () => onOpenRecord(current) : undefined} />}
  </>
}
