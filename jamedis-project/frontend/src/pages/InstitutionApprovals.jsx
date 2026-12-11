import { useCallback, useEffect, useState } from 'react';
import { Building2, Loader2 } from 'lucide-react';
import api, { getErrorMessage } from '../api.js';
import Alert from '../components/Alert.jsx';
import { formatDateTime } from '../utils.js';

const TABS = ['pending', 'approved', 'suspended', 'rejected'];

// Platform operators only: review institutions that applied to join JAMEDIS.
export default function InstitutionApprovals() {
  const [tab, setTab] = useState('pending');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/api/institutions/admin/list', { params: { status: tab } });
      setItems(data);
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to load institutions.'));
    } finally {
      setLoading(false);
    }
  }, [tab]);

  useEffect(() => { load(); }, [load]);

  const decide = async (inst, decision) => {
    setBusy(`${inst.id}:${decision}`);
    setError('');
    try {
      const { data } = await api.post(`/api/institutions/admin/${inst.id}/${decision}`);
      setFlash(data.message);
      await load();
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to update the institution.'));
    } finally {
      setBusy(null);
    }
  };

  const Btn = ({ inst, decision, label, className }) => (
    <button type="button" disabled={busy !== null} className={className} onClick={() => decide(inst, decision)}>
      {busy === `${inst.id}:${decision}` && <Loader2 size={14} className="animate-spin" />} {label}
    </button>
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Institution approvals</h1>
        <p className="mt-1 text-sm text-slate-500">Check the Ministry of Health registration number before approving. Approving activates the applicant's account and emails them.</p>
      </div>
      {flash && <Alert type="success" onClose={() => setFlash('')}>{flash}</Alert>}
      {error && <Alert onClose={() => setError('')}>{error}</Alert>}

      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold capitalize transition ${tab === t ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{t}</button>
        ))}
      </div>

      {loading ? (
        <div className="h-32 animate-pulse rounded-2xl bg-slate-100" />
      ) : items.length === 0 ? (
        <div className="card px-5 py-14 text-center text-sm text-slate-500"><Building2 size={32} className="mx-auto mb-3 text-slate-300" />Nothing {tab}.</div>
      ) : (
        <ul className="space-y-4">
          {items.map((i) => (
            <li key={i.id} className="card p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-base font-semibold text-slate-900">{i.name}</p>
                  <p className="text-sm text-slate-500">{i.type}{i.ownership ? `, ${i.ownership}` : ''} · MOH no. <span className="font-mono text-slate-700">{i.registration_number || 'none'}</span></p>
                </div>
                <div className="flex gap-2">
                  {i.status === 'pending' && (<><Btn inst={i} decision="approve" label="Approve" className="btn-primary !py-2" /><Btn inst={i} decision="reject" label="Reject" className="btn-danger" /></>)}
                  {i.status === 'approved' && <Btn inst={i} decision="suspend" label="Suspend" className="btn-danger" />}
                  {['suspended', 'rejected'].includes(i.status) && <Btn inst={i} decision="approve" label="Approve" className="btn-primary !py-2" />}
                </div>
              </div>
              <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">Primary contact</dt><dd className="text-slate-800">{i.primary_contact_name}</dd></div>
                <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">Email / phone</dt><dd className="text-slate-800">{i.contact_email} · {i.contact_number}</dd></div>
                <div className="sm:col-span-2"><dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">Address</dt><dd className="text-slate-800">{i.address}</dd></div>
                <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">Applied</dt><dd className="text-slate-800">{formatDateTime(i.created_at)}</dd></div>
              </dl>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
