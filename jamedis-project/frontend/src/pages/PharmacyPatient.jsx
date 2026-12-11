import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ShieldAlert, Pill, Loader2, MessageSquare, BadgeCheck, BadgeAlert, PauseCircle } from 'lucide-react';
import api, { getErrorMessage } from '../api.js';
import Alert from '../components/Alert.jsx';
import Modal from '../components/Modal.jsx';
import { calcAge, formatDate, formatDateTime, initials } from '../utils.js';

// What a pharmacist may see: name, allergies (safety) and prescriptions. No notes, no TRN, no history.
export default function PharmacyPatient({ user }) {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState(location.state?.flash || '');
  const [dispensing, setDispensing] = useState(null); // prescription being confirmed
  const [asking, setAsking] = useState(null); // prescription being queried
  const [note, setNote] = useState('');
  const [question, setQuestion] = useState({ subject: '', body: '' });
  const [saving, setSaving] = useState(false);
  const [dialogError, setDialogError] = useState('');

  const isPharmacist = user.role === 'pharmacist';

  const load = useCallback(async () => {
    try {
      const res = await api.get(`/api/pharmacy/patients/${id}`);
      setData(res.data);
      setError('');
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to load this patient.'));
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (location.state?.flash) navigate(location.pathname, { replace: true, state: null });
  }, [location, navigate]);

  const dispense = async () => {
    setSaving(true);
    setDialogError('');
    try {
      const res = await api.post(`/api/pharmacy/prescriptions/${dispensing.id}/dispense`, { note });
      setFlash(res.data.message);
      setDispensing(null);
      setNote('');
      await load();
    } catch (err) {
      setDialogError(getErrorMessage(err, 'Unable to dispense.'));
    } finally {
      setSaving(false);
    }
  };

  const ask = async (e) => {
    e.preventDefault();
    setSaving(true);
    setDialogError('');
    try {
      const res = await api.post(`/api/pharmacy/prescriptions/${asking.id}/queries`, question);
      navigate(`/queries/${res.data.query_id}`, { state: { flash: res.data.message } });
    } catch (err) {
      setDialogError(getErrorMessage(err, 'Unable to send the question.'));
      setSaving(false);
    }
  };

  if (error) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <Link to="/pharmacy" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-700"><ArrowLeft size={16} /> Pharmacy desk</Link>
        <Alert>{error}</Alert>
        <Link to="/check-in" className="btn-primary">Verify the patient again</Link>
      </div>
    );
  }
  if (!data) return <div className="mx-auto h-48 max-w-3xl animate-pulse rounded-2xl bg-slate-100" />;

  const { patient, allergies, prescriptions } = data;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link to="/pharmacy" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-700"><ArrowLeft size={16} /> Pharmacy desk</Link>
      {flash && <Alert type="success" onClose={() => setFlash('')}>{flash}</Alert>}

      <div className="card flex items-center gap-4 p-6">
        {patient.profile_photo_url ? (
          <img src={patient.profile_photo_url} alt="" className="h-16 w-16 rounded-full object-cover" />
        ) : (
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-100 text-xl font-semibold text-brand-700">{initials(patient.first_name, patient.last_name)}</div>
        )}
        <div>
          <h1 className="text-xl font-semibold text-slate-900">{patient.first_name} {patient.last_name}</h1>
          <p className="text-sm text-slate-500">{formatDate(patient.date_of_birth)} · {calcAge(patient.date_of_birth)} years old</p>
          <span className={`mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${patient.is_photo_verified ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
            {patient.is_photo_verified ? <BadgeCheck size={14} /> : <BadgeAlert size={14} />}
            {patient.is_photo_verified ? 'Photo ID verified' : 'Photo ID not verified'}
          </span>
        </div>
      </div>

      <div className={`flex items-start gap-3 rounded-xl border p-4 ${allergies.length ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-white'}`}>
        <ShieldAlert size={20} className={allergies.length ? 'mt-0.5 text-red-600' : 'mt-0.5 text-slate-400'} />
        <div>
          <p className={`text-sm font-semibold ${allergies.length ? 'text-red-800' : 'text-slate-700'}`}>Allergies</p>
          {allergies.length === 0 ? (
            <p className="text-sm text-slate-500">None on record. Always ask the patient.</p>
          ) : (
            <ul className="mt-1 text-sm text-red-800">{allergies.map((a) => <li key={a.id}><strong>{a.title}</strong>{a.detail ? `: ${a.detail}` : ''}</li>)}</ul>
          )}
        </div>
      </div>

      <section className="card">
        <div className="flex items-center gap-2.5 border-b border-slate-200 p-5">
          <Pill size={18} className="text-brand-600" />
          <h2 className="text-base font-semibold text-slate-900">Prescriptions</h2>
          <span className="ml-auto text-xs text-slate-400">Access until {formatDateTime(data.access_expires_at)}</span>
        </div>
        {prescriptions.length === 0 ? (
          <p className="px-5 py-12 text-center text-sm text-slate-500">No active prescriptions.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {prescriptions.map((rx) => (
              <li key={rx.id} className="space-y-3 px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-base font-semibold text-slate-900">{rx.medication_name}</p>
                    <p className="text-sm text-slate-700">{rx.dosage}{rx.quantity ? ` · quantity ${rx.quantity}` : ''}</p>
                    {rx.instructions && <p className="text-sm text-slate-500">{rx.instructions}</p>}
                    <p className="mt-1 text-xs text-slate-400">
                      Dr. {rx.doctor_name}, {rx.prescriber_institution}{rx.prescriber_phone ? ` (${rx.prescriber_phone})` : ''} · written {formatDate(rx.created_at)}
                      {rx.valid_until ? ` · valid until ${formatDate(rx.valid_until)}` : ''}
                    </p>
                    <p className="text-xs text-slate-400">
                      Fills used {rx.fills_used} of {1 + rx.refills_allowed}{rx.last_dispensed_at ? ` · last dispensed ${formatDateTime(rx.last_dispensed_at)}` : ''}
                    </p>
                  </div>
                  {rx.on_hold ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700"><PauseCircle size={14} /> On hold: waiting for prescriber</span>
                  ) : rx.fills_remaining === 0 ? (
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-500">No fills left</span>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-3">
                  {isPharmacist && (
                    <button type="button" disabled={!rx.can_dispense} className="btn-primary !py-2" onClick={() => { setDispensing(rx); setDialogError(''); setNote(''); }}>
                      Dispense
                    </button>
                  )}
                  {isPharmacist && (rx.open_query_id ? (
                    <Link to={`/queries/${rx.open_query_id}`} className="btn-secondary !py-2"><MessageSquare size={16} /> View conversation</Link>
                  ) : (
                    <button type="button" className="btn-secondary !py-2" onClick={() => { setAsking(rx); setDialogError(''); setQuestion({ subject: `${rx.medication_name}: clarification`, body: '' }); }}>
                      <MessageSquare size={16} /> Contact prescriber
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {!isPharmacist && <p className="text-center text-xs text-slate-400">Only licensed pharmacists can dispense. You are signed in as pharmacy staff.</p>}

      {dispensing && (
        <Modal title={`Dispense ${dispensing.medication_name}?`} onClose={() => setDispensing(null)}>
          <div className="space-y-4">
            {dialogError && <Alert>{dialogError}</Alert>}
            <p className="text-sm text-slate-700">
              {dispensing.dosage}{dispensing.quantity ? `, quantity ${dispensing.quantity}` : ''} for {patient.first_name} {patient.last_name}.
              This records the fill ({dispensing.fills_used + 1} of {1 + dispensing.refills_allowed}) under your licence {user.license_number}.
            </p>
            {allergies.length > 0 && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">Allergies on record: {allergies.map((a) => a.title).join(', ')}</p>}
            <div>
              <label htmlFor="d_note" className="label">Note (optional)</label>
              <input id="d_note" maxLength={255} value={note} onChange={(e) => setNote(e.target.value)} className="input" placeholder="e.g. counselled on side effects" />
            </div>
            <div className="flex justify-end gap-3">
              <button type="button" className="btn-secondary" onClick={() => setDispensing(null)}>Cancel</button>
              <button type="button" disabled={saving} className="btn-primary" onClick={dispense}>
                {saving && <Loader2 size={16} className="animate-spin" />} Confirm dispense
              </button>
            </div>
          </div>
        </Modal>
      )}

      {asking && (
        <Modal title={`Ask the prescriber about ${asking.medication_name}`} onClose={() => setAsking(null)}>
          <form onSubmit={ask} className="space-y-4">
            {dialogError && <Alert>{dialogError}</Alert>}
            <p className="text-xs text-slate-500">To Dr. {asking.doctor_name}, {asking.prescriber_institution}. Dispensing is on hold until they reply.</p>
            <div>
              <label htmlFor="q_sub" className="label">Subject</label>
              <input id="q_sub" required minLength={3} maxLength={150} value={question.subject} onChange={(e) => setQuestion((q) => ({ ...q, subject: e.target.value }))} className="input" />
            </div>
            <div>
              <label htmlFor="q_body" className="label">Your question or the change you need</label>
              <textarea id="q_body" required rows={4} minLength={5} maxLength={2000} value={question.body} onChange={(e) => setQuestion((q) => ({ ...q, body: e.target.value }))} className="input" placeholder="e.g. The dose looks unusually high for this patient's age. Please confirm." />
            </div>
            <div className="flex justify-end gap-3">
              <button type="button" className="btn-secondary" onClick={() => setAsking(null)}>Cancel</button>
              <button type="submit" disabled={saving} className="btn-primary">{saving && <Loader2 size={16} className="animate-spin" />} Send question</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
