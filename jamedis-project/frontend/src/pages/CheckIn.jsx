import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Loader2, Search, ShieldCheck, UserPlus, BadgeCheck, Phone, Mail } from 'lucide-react';
import api, { getErrorMessage } from '../api.js';
import Alert from '../components/Alert.jsx';
import CodeInput from '../components/CodeInput.jsx';

const ID_TYPES = [
  ['national_id', 'National ID'],
  ['drivers_licence', "Driver's licence"],
  ['passport', 'Passport'],
  ['voters_id', "Voter's ID"],
  ['other', 'Other government ID'],
];

// Step 1: find the patient (name + masked contact details only).
// Step 2: verify the patient. Nothing about the patient is visible until this succeeds.
export default function CheckIn() {
  const navigate = useNavigate();
  const [mode, setMode] = useState('name'); // 'name' | 'id'
  const [query, setQuery] = useState({ jamedis_id: '', last_name: '', first_name: '', dob: '' });
  const [results, setResults] = useState(null);
  const [selected, setSelected] = useState(null);
  const [method, setMethod] = useState('totp'); // 'totp' | 'override'
  const [code, setCode] = useState('');
  const [override, setOverride] = useState({ id_type: 'national_id', id_last4: '', reason: '' });
  const [photoChecked, setPhotoChecked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const today = new Date().toISOString().split('T')[0];
  const setQ = (field) => (e) => setQuery((q) => ({ ...q, [field]: e.target.value }));

  const search = async (e) => {
    e.preventDefault();
    setError('');
    setSelected(null);
    setLoading(true);
    try {
      const params = mode === 'id' ? { jamedis_id: query.jamedis_id } : { last_name: query.last_name, first_name: query.first_name, dob: query.dob };
      const { data } = await api.get('/api/patients/search', { params });
      setResults(data.results);
    } catch (err) {
      setResults(null);
      setError(getErrorMessage(err, 'Unable to search.'));
    } finally {
      setLoading(false);
    }
  };

  const choose = (patient) => {
    setSelected(patient);
    setMethod(patient.has_2fa ? 'totp' : 'override');
    setCode('');
    setPhotoChecked(false);
    setError('');
  };

  const verify = async (e) => {
    e.preventDefault();
    setError('');
    if (!photoChecked) return setError('Confirm that you compared the patient with their government photo ID.');
    setLoading(true);
    try {
      const body = method === 'totp' ? { patient_id: selected.id, method: 'totp', code } : { patient_id: selected.id, method: 'override', ...override };
      const { data } = await api.post('/api/patients/check-in', body);
      // Clinics land on the full record; pharmacies on the prescription desk.
      navigate(data.scope === 'pharmacy' ? `/pharmacy/patients/${selected.id}` : `/patients/${selected.id}`, { state: { flash: data.message } });
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to verify the patient.'));
      if (err?.response?.data?.can_override) setMethod('override');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link to="/" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-700">
        <ArrowLeft size={16} /> Back
      </Link>

      <div className="card p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><Search size={22} /></div>
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Find and verify a patient</h1>
            <p className="text-sm text-slate-500">You only see a name and masked contact details until the patient is verified.</p>
          </div>
        </div>

        <div className="mt-6 flex gap-2">
          {[['name', 'Name and date of birth'], ['id', 'JAMEDIS ID']].map(([key, label]) => (
            <button key={key} type="button" onClick={() => { setMode(key); setResults(null); setSelected(null); }}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${mode === key ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
              {label}
            </button>
          ))}
        </div>

        <form onSubmit={search} className="mt-4 grid gap-4 sm:grid-cols-2">
          {mode === 'id' ? (
            <div className="sm:col-span-2">
              <label htmlFor="s_id" className="label">JAMEDIS ID</label>
              <input id="s_id" required value={query.jamedis_id} onChange={setQ('jamedis_id')} placeholder="JM-XXXX-XXXX" className="input uppercase" />
            </div>
          ) : (
            <>
              <div>
                <label htmlFor="s_last" className="label">Last name</label>
                <input id="s_last" required value={query.last_name} onChange={setQ('last_name')} className="input" />
              </div>
              <div>
                <label htmlFor="s_first" className="label">First name (optional)</label>
                <input id="s_first" value={query.first_name} onChange={setQ('first_name')} className="input" />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="s_dob" className="label">Date of birth</label>
                <input id="s_dob" type="date" required max={today} value={query.dob} onChange={setQ('dob')} className="input" />
              </div>
            </>
          )}
          <div className="sm:col-span-2">
            <button type="submit" disabled={loading && !selected} className="btn-primary w-full sm:w-auto">
              {loading && !selected ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />} Search
            </button>
          </div>
        </form>

        {error && !selected && <div className="mt-5"><Alert>{error}</Alert></div>}

        {results && (
          <div className="mt-6">
            {results.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center">
                <p className="text-sm font-medium text-slate-700">No matching patient found.</p>
                <p className="mt-1 text-sm text-slate-500">If this is their first visit to any JAMEDIS institution, register them.</p>
                <Link to="/register-patient" className="btn-primary mt-4"><UserPlus size={16} /> Register a new patient</Link>
              </div>
            ) : (
              <ul className="space-y-3">
                {results.map((p) => (
                  <li key={p.id} className={`rounded-xl border p-4 ${selected?.id === p.id ? 'border-brand-500 bg-brand-50/40' : 'border-slate-200'}`}>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-semibold text-slate-900">{p.first_name} {p.last_name}</p>
                        <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                          {p.masked_phone && <span className="inline-flex items-center gap-1"><Phone size={12} /> {p.masked_phone}</span>}
                          {p.masked_email && <span className="inline-flex items-center gap-1"><Mail size={12} /> {p.masked_email}</span>}
                        </p>
                      </div>
                      <button type="button" className="btn-secondary !py-2" onClick={() => choose(p)}>
                        {p.checked_in ? 'Verify again' : 'Verify patient'}
                      </button>
                    </div>
                    {p.checked_in && <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700"><BadgeCheck size={14} /> Already checked in at your institution</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {selected && (
        <form onSubmit={verify} className="card space-y-5 p-8">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><ShieldCheck size={22} /></div>
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Verify {selected.first_name} {selected.last_name}</h2>
              <p className="text-sm text-slate-500">The patient proves it is them, in person, then you open their record.</p>
            </div>
          </div>

          {error && <Alert>{error}</Alert>}

          <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
            <input type="checkbox" checked={photoChecked} onChange={(e) => setPhotoChecked(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300" />
            <span>I compared the patient's face with their government photo ID.</span>
          </label>

          {selected.has_2fa && (
            <div className="flex gap-2">
              {[['totp', "Patient's code"], ['override', 'No code available']].map(([key, label]) => (
                <button key={key} type="button" onClick={() => setMethod(key)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${method === key ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
                  {label}
                </button>
              ))}
            </div>
          )}

          {method === 'totp' ? (
            <div>
              <CodeInput id="v_code" label="6-digit code from the patient's authenticator app" value={code} onChange={setCode} autoFocus />
              <p className="mt-2 text-xs text-slate-500">The patient opens their authenticator app and reads you the code. It changes every 30 seconds and works once.</p>
            </div>
          ) : (
            <div className="space-y-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
              <p className="text-sm text-amber-900">
                {selected.has_2fa
                  ? 'Emergency access (doctors and nurses only). It expires automatically, is flagged for review, and the patient can see it.'
                  : 'This patient has not set up an authenticator app yet. Photo ID is accepted as a temporary override. It expires automatically and is flagged for review.'}
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="o_type" className="label">Type of photo ID</label>
                  <select id="o_type" value={override.id_type} onChange={(e) => setOverride((o) => ({ ...o, id_type: e.target.value }))} className="input">
                    {ID_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="o_last4" className="label">Last 4 characters of the ID (optional)</label>
                  <input id="o_last4" maxLength={4} value={override.id_last4} onChange={(e) => setOverride((o) => ({ ...o, id_last4: e.target.value }))} className="input" />
                </div>
              </div>
              <div>
                <label htmlFor="o_reason" className="label">{selected.has_2fa ? 'Reason for emergency access (required)' : 'Note (optional)'}</label>
                <textarea id="o_reason" rows={2} maxLength={500} required={selected.has_2fa} value={override.reason} onChange={(e) => setOverride((o) => ({ ...o, reason: e.target.value }))} className="input" />
              </div>
            </div>
          )}

          <button type="submit" disabled={loading || (method === 'totp' && code.length !== 6)} className="btn-primary w-full">
            {loading && <Loader2 size={18} className="animate-spin" />}
            {loading ? 'Verifying...' : method === 'totp' ? 'Verify and check in' : 'Check in with override'}
          </button>
        </form>
      )}
    </div>
  );
}
