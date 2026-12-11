import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, MessageSquare, Loader2, CheckCircle2, Pencil, Send } from 'lucide-react';
import api, { getErrorMessage } from '../api.js';
import Alert from '../components/Alert.jsx';
import { formatDateTime } from '../utils.js';

const STATUS = {
  open: 'bg-amber-50 text-amber-700',
  answered: 'bg-emerald-50 text-emerald-700',
  resolved: 'bg-slate-100 text-slate-500',
};
const cap = (s) => s[0].toUpperCase() + s.slice(1);

/* ---------------------------------- List ---------------------------------- */
function QueryList() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/api/queries')
      .then(({ data }) => setItems(data))
      .catch((err) => setError(getErrorMessage(err, 'Unable to load conversations.')))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Prescription queries</h1>
        <p className="mt-1 text-sm text-slate-500">Questions between pharmacists and prescribers about a prescription. Dispensing stays on hold until the prescriber answers.</p>
      </div>
      {error && <Alert>{error}</Alert>}
      {loading ? (
        <div className="h-32 animate-pulse rounded-2xl bg-slate-100" />
      ) : items.length === 0 ? (
        <div className="card px-5 py-14 text-center text-sm text-slate-500"><MessageSquare size={32} className="mx-auto mb-3 text-slate-300" />No conversations yet.</div>
      ) : (
        <ul className="space-y-3">
          {items.map((q) => (
            <li key={q.id}>
              <Link to={`/queries/${q.id}`} className="card block p-5 transition hover:border-slate-300">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-900">{q.subject}</p>
                    <p className="mt-1 text-sm text-slate-600">{q.medication_name}, {q.dosage} · {q.patient_label}</p>
                    <p className="mt-1 text-xs text-slate-400">With {q.counterpart} · {q.message_count} message{q.message_count === 1 ? '' : 's'} · last activity {formatDateTime(q.last_message_at || q.created_at)}</p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${STATUS[q.status]}`}>{cap(q.status)}</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* --------------------------------- Thread ---------------------------------- */
function QueryThread({ id }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [thread, setThread] = useState(null);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState(location.state?.flash || '');
  const [reply, setReply] = useState('');
  const [adjust, setAdjust] = useState({ open: false, dosage: '', reason: '' });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`/api/queries/${id}`);
      setThread(data);
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to load this conversation.'));
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (location.state?.flash) navigate(location.pathname, { replace: true, state: null });
  }, [location, navigate]);

  const run = async (fn, okMessage) => {
    setSaving(true);
    setError('');
    try {
      const res = await fn();
      setFlash(okMessage || res.data.message);
      await load();
      return true;
    } catch (err) {
      setError(getErrorMessage(err, 'That did not work.'));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const send = async (e) => {
    e.preventDefault();
    if (await run(() => api.post(`/api/queries/${id}/messages`, { body: reply }))) setReply('');
  };
  const resolve = () => run(() => api.patch(`/api/queries/${id}`, { status: 'resolved' }));
  const submitAdjust = async (e) => {
    e.preventDefault();
    if (await run(() => api.post(`/api/queries/${id}/adjust`, { dosage: adjust.dosage, reason: adjust.reason }))) {
      setAdjust({ open: false, dosage: '', reason: '' });
    }
  };

  if (!thread) return error ? <div className="mx-auto max-w-3xl"><Alert>{error}</Alert></div> : <div className="mx-auto h-48 max-w-3xl animate-pulse rounded-2xl bg-slate-100" />;

  const mine = thread.viewer_side;
  const canReply = thread.status !== 'resolved' && thread.can_reply;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link to="/queries" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-700"><ArrowLeft size={16} /> All conversations</Link>
      {flash && <Alert type="success" onClose={() => setFlash('')}>{flash}</Alert>}
      {error && <Alert onClose={() => setError('')}>{error}</Alert>}

      <div className="card p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">{thread.subject}</h1>
            <p className="mt-1 text-sm text-slate-600">{thread.patient_label}</p>
          </div>
          <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${STATUS[thread.status]}`}>{cap(thread.status)}</span>
        </div>
        <dl className="mt-4 grid gap-4 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2">
          <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">Prescription</dt><dd className="mt-1 font-medium text-slate-800">{thread.prescription.medication_name}, {thread.prescription.dosage}</dd>{thread.prescription.instructions && <dd className="text-slate-500">{thread.prescription.instructions}</dd>}</div>
          <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">Between</dt><dd className="mt-1 text-slate-800">{thread.pharmacy_name} and Dr. {thread.prescriber_name} ({thread.prescriber_institution_name})</dd></div>
        </dl>
      </div>

      <ul className="space-y-3">
        {thread.messages.map((m) => (
          <li key={m.id} className={m.is_system ? 'rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-600' : 'card p-4'}>
            <p className="text-xs text-slate-400"><span className="font-semibold text-slate-700">{m.sender_name}</span> · {m.sender_institution} · {formatDateTime(m.created_at)}</p>
            <p className="mt-2 whitespace-pre-wrap text-sm text-slate-800">{m.body}</p>
          </li>
        ))}
      </ul>

      {thread.status !== 'resolved' && (
        <>
          {thread.can_adjust && (
            <section className="card p-5">
              {adjust.open ? (
                <form onSubmit={submitAdjust} className="space-y-4">
                  <h2 className="text-sm font-semibold text-slate-900">Adjust this prescription</h2>
                  <p className="text-xs text-slate-500">Current dosage: {thread.prescription.dosage}. The change is recorded with your name and reason, and the pharmacist is told.</p>
                  <div>
                    <label htmlFor="a_dose" className="label">New dosage</label>
                    <input id="a_dose" required maxLength={100} value={adjust.dosage} onChange={(e) => setAdjust((a) => ({ ...a, dosage: e.target.value }))} className="input" />
                  </div>
                  <div>
                    <label htmlFor="a_reason" className="label">Reason</label>
                    <input id="a_reason" required minLength={5} maxLength={500} value={adjust.reason} onChange={(e) => setAdjust((a) => ({ ...a, reason: e.target.value }))} className="input" />
                  </div>
                  <div className="flex gap-3">
                    <button type="button" className="btn-secondary" onClick={() => setAdjust({ open: false, dosage: '', reason: '' })}>Cancel</button>
                    <button type="submit" disabled={saving} className="btn-primary">{saving && <Loader2 size={16} className="animate-spin" />} Save change</button>
                  </div>
                </form>
              ) : (
                <button type="button" className="btn-secondary" onClick={() => setAdjust({ open: true, dosage: thread.prescription.dosage, reason: '' })}><Pencil size={16} /> Adjust the dosage</button>
              )}
            </section>
          )}

          {canReply && (
            <form onSubmit={send} className="card space-y-4 p-5">
              <label htmlFor="reply" className="label">{mine === 'pharmacy' ? 'Follow up with the prescriber' : 'Reply to the pharmacist'}</label>
              <textarea id="reply" required rows={3} maxLength={2000} value={reply} onChange={(e) => setReply(e.target.value)} className="input" />
              <div className="flex flex-wrap gap-3">
                <button type="submit" disabled={saving || !reply.trim()} className="btn-primary">{saving ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} Send</button>
                <button type="button" disabled={saving} onClick={resolve} className="btn-secondary"><CheckCircle2 size={16} /> Mark resolved</button>
              </div>
            </form>
          )}
        </>
      )}
    </div>
  );
}

export default function Queries() {
  const { id } = useParams();
  return id ? <QueryThread id={id} /> : <QueryList />;
}
