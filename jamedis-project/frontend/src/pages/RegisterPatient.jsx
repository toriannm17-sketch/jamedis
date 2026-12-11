import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Loader2, UserPlus, Printer, KeyRound } from 'lucide-react';
import api, { getErrorMessage } from '../api.js';
import Alert from '../components/Alert.jsx';

const ID_TYPES = [
  ['national_id', 'National ID'],
  ['drivers_licence', "Driver's licence"],
  ['passport', 'Passport'],
  ['voters_id', "Voter's ID"],
  ['other', 'Other government ID'],
];
const initialForm = {
  first_name: '', last_name: '', trn: '', dob: '', phone: '', email: '', address: '',
  id_type: 'national_id', id_last4: '', id_checked: false, consent: false,
};

// First visit to any JAMEDIS institution. Creates the record, checks the patient in and prints their claim code.
export default function RegisterPatient() {
  const navigate = useNavigate();
  const [form, setForm] = useState(initialForm);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);

  const today = new Date().toISOString().split('T')[0];
  const update = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));
  const tick = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.checked }));

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const trn = form.trn.replace(/[\s-]/g, '');
    if (!/^\d{9}$/.test(trn)) return setError('TRN must be exactly 9 digits.');
    setLoading(true);
    try {
      const { data } = await api.post('/api/patients/register', { ...form, trn });
      setDone(data);
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to register the patient.'));
    } finally {
      setLoading(false);
    }
  };

  if (done) {
    return (
      <div className="mx-auto max-w-xl space-y-6">
        <div className="card p-8">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"><KeyRound size={22} /></div>
            <div>
              <h1 className="text-xl font-semibold text-slate-900">{done.patient.first_name} {done.patient.last_name} is registered</h1>
              <p className="text-sm text-slate-500">Give the patient this slip. It is shown only once.</p>
            </div>
          </div>
          <dl className="mt-6 grid gap-4 rounded-xl bg-slate-50 p-5 sm:grid-cols-2">
            <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">JAMEDIS ID</dt><dd className="mt-1 font-mono text-lg font-semibold">{done.patient.jamedis_id}</dd></div>
            <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">Claim code (valid {done.claim_expires_in_days} days)</dt><dd className="mt-1 font-mono text-lg font-semibold">{done.claim_code}</dd></div>
          </dl>
          <p className="mt-4 text-sm text-slate-600">
            With these, the patient creates their own account at <strong>/portal/register</strong>, links an authenticator app, and from then on confirms every check-in with a code only they can see.
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <button type="button" className="btn-secondary" onClick={() => window.print()}><Printer size={16} /> Print slip</button>
            <button type="button" className="btn-primary flex-1"
              onClick={() => navigate(done.scope === 'pharmacy' ? `/pharmacy/patients/${done.patient.id}` : `/patients/${done.patient.id}`, { state: { flash: done.message } })}>
              Continue to the patient
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link to="/check-in" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-700"><ArrowLeft size={16} /> Back to search</Link>
      <div className="card p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><UserPlus size={22} /></div>
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Register a new patient</h1>
            <p className="text-sm text-slate-500">Only for patients with no JAMEDIS record. Search first to avoid duplicates.</p>
          </div>
        </div>

        {error && <div className="mt-6"><Alert>{error}</Alert></div>}

        <form onSubmit={submit} className="mt-6 grid gap-5 sm:grid-cols-2">
          <div><label htmlFor="g_first" className="label">First name</label><input id="g_first" required value={form.first_name} onChange={update('first_name')} className="input" /></div>
          <div><label htmlFor="g_last" className="label">Last name</label><input id="g_last" required value={form.last_name} onChange={update('last_name')} className="input" /></div>
          <div><label htmlFor="g_trn" className="label">TRN</label><input id="g_trn" required inputMode="numeric" maxLength={11} value={form.trn} onChange={update('trn')} placeholder="123-456-789" className="input" /></div>
          <div><label htmlFor="g_dob" className="label">Date of birth</label><input id="g_dob" type="date" required max={today} value={form.dob} onChange={update('dob')} className="input" /></div>
          <div><label htmlFor="g_phone" className="label">Phone</label><input id="g_phone" type="tel" value={form.phone} onChange={update('phone')} placeholder="876-000-0000" className="input" /></div>
          <div><label htmlFor="g_email" className="label">Email</label><input id="g_email" type="email" value={form.email} onChange={update('email')} className="input" /></div>
          <div className="sm:col-span-2"><label htmlFor="g_addr" className="label">Address</label><input id="g_addr" value={form.address} onChange={update('address')} className="input" /></div>

          <div className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:col-span-2 sm:grid-cols-2">
            <div>
              <label htmlFor="g_idtype" className="label">Type of photo ID checked</label>
              <select id="g_idtype" value={form.id_type} onChange={update('id_type')} className="input">
                {ID_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="g_last4" className="label">Last 4 characters of the ID (optional)</label>
              <input id="g_last4" maxLength={4} value={form.id_last4} onChange={update('id_last4')} className="input" />
            </div>
            <label className="flex items-start gap-3 text-sm text-slate-700 sm:col-span-2">
              <input type="checkbox" checked={form.id_checked} onChange={tick('id_checked')} className="mt-0.5 h-4 w-4 rounded border-slate-300" />
              <span>I checked the patient's government photo ID and it matches the person in front of me. (We record the ID type only, never a copy of the document.)</span>
            </label>
          </div>

          <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700 sm:col-span-2">
            <input type="checkbox" checked={form.consent} onChange={tick('consent')} className="mt-0.5 h-4 w-4 rounded border-slate-300" />
            <span>The patient has consented to a digital health record being created and shared with institutions involved in their care. Their details are used only for identification and clinical safety.</span>
          </label>

          <div className="sm:col-span-2">
            <button type="submit" disabled={loading || !form.id_checked || !form.consent} className="btn-primary w-full">
              {loading && <Loader2 size={18} className="animate-spin" />}
              {loading ? 'Registering...' : 'Register and check in'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
