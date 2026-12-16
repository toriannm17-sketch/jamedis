import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Activity, Loader2, Smartphone, KeyRound, Printer } from 'lucide-react';
import api, { getErrorMessage } from '../api.js';
import Alert from '../components/Alert.jsx';
import CodeInput from '../components/CodeInput.jsx';

const initialForm = { jamedis_id: '', claim_code: '', email: '', password: '', confirm_password: '' };

// Three steps: 1) details + the claim code your clinic gave you, 2) link your authenticator app, 3) save recovery codes.
export default function PortalRegister() {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [form, setForm] = useState(initialForm);
  const [setup, setSetup] = useState(null); // { setup_token, qr_data_url, manual_key }
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const update = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const submitDetails = async (e) => {
    e.preventDefault();
    setError('');
    if (form.password.length < 8 || !/[A-Za-z]/.test(form.password) || !/\d/.test(form.password)) return setError('Password needs 8+ characters with letters and numbers.');
    if (form.password !== form.confirm_password) return setError('Passwords do not match.');
    setLoading(true);
    try {
      const { confirm_password, ...rest } = form;
      const { data } = await api.post('/api/portal/register', rest);
      setSetup(data);
      setStep(2);
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to create your account.'));
    } finally {
      setLoading(false);
    }
  };

  const confirmApp = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { data } = await api.post('/api/portal/register/confirm', { setup_token: setup.setup_token, code });
      setRecovery(data.recovery_codes);
      setStep(3);
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to confirm the code.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6 py-12">
      <div className="w-full max-w-xl">
        <Link to="/" aria-label="JAMEDIS home" className="mx-auto mb-8 flex w-fit items-center justify-center gap-2.5 rounded-lg">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-600"><Activity size={24} className="text-white" /></div>
          <span className="text-xl font-bold tracking-wide text-brand-900">JAMEDIS</span>
        </Link>

        <div className="card p-8">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Step {step} of 3</p>

          {step === 1 && (
            <>
              <h1 className="mt-1 text-2xl font-semibold text-slate-900">Create your patient account</h1>
              <p className="mt-2 text-sm text-slate-500">
                Your clinic or pharmacy gives you a <strong>JAMEDIS ID</strong> and a one-time <strong>claim code</strong> after checking your photo ID. You need both to create an account.
              </p>
              {error && <div className="mt-6"><Alert>{error}</Alert></div>}
              <form onSubmit={submitDetails} className="mt-6 grid gap-5 sm:grid-cols-2">
                <div>
                  <label htmlFor="r_id" className="label">JAMEDIS ID</label>
                  <input id="r_id" required value={form.jamedis_id} onChange={update('jamedis_id')} placeholder="JM-XXXX-XXXX" className="input uppercase" />
                </div>
                <div>
                  <label htmlFor="r_claim" className="label">Claim code</label>
                  <input id="r_claim" required value={form.claim_code} onChange={update('claim_code')} placeholder="XXXXX-XXXXX" className="input uppercase" />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="r_email" className="label">Email</label>
                  <input id="r_email" type="email" required autoComplete="email" value={form.email} onChange={update('email')} className="input" />
                </div>
                <div>
                  <label htmlFor="r_pw" className="label">Password</label>
                  <input id="r_pw" type="password" required minLength={8} autoComplete="new-password" value={form.password} onChange={update('password')} placeholder="8+ characters, letters and numbers" className="input" />
                </div>
                <div>
                  <label htmlFor="r_pw2" className="label">Confirm password</label>
                  <input id="r_pw2" type="password" required autoComplete="new-password" value={form.confirm_password} onChange={update('confirm_password')} className="input" />
                </div>
                <div className="sm:col-span-2">
                  <button type="submit" disabled={loading} className="btn-primary w-full">
                    {loading && <Loader2 size={18} className="animate-spin" />}
                    {loading ? 'Checking...' : 'Continue'}
                  </button>
                </div>
              </form>
            </>
          )}

          {step === 2 && setup && (
            <>
              <h1 className="mt-1 flex items-center gap-2 text-2xl font-semibold text-slate-900"><Smartphone size={22} /> Link your authenticator app</h1>
              <p className="mt-2 text-sm text-slate-500">
                Install a free authenticator app (Authy, Google Authenticator or Microsoft Authenticator), scan this code, then type the 6-digit number it shows.
                You will use this app every time you sign in and every time you check in at a clinic or pharmacy.
              </p>
              {error && <div className="mt-6"><Alert>{error}</Alert></div>}
              <div className="mt-6 flex flex-col items-center gap-3">
                <img src={setup.qr_data_url} alt="QR code to add JAMEDIS to your authenticator app" className="h-52 w-52 rounded-lg border border-slate-200" />
                <details className="text-center text-xs text-slate-500">
                  <summary className="cursor-pointer font-medium text-brand-700">Can't scan? Enter this key instead</summary>
                  <p className="mt-2 break-all font-mono text-sm text-slate-800">{setup.manual_key}</p>
                </details>
              </div>
              <form onSubmit={confirmApp} className="mt-6 space-y-5">
                <CodeInput id="r_code" label="Code from the app" value={code} onChange={setCode} autoFocus />
                <button type="submit" disabled={loading || code.length !== 6} className="btn-primary w-full">
                  {loading && <Loader2 size={18} className="animate-spin" />}
                  {loading ? 'Checking...' : 'Confirm and finish'}
                </button>
              </form>
            </>
          )}

          {step === 3 && (
            <>
              <h1 className="mt-1 flex items-center gap-2 text-2xl font-semibold text-slate-900"><KeyRound size={22} /> Save your recovery codes</h1>
              <p className="mt-2 text-sm text-slate-500">
                If you lose your phone, each of these codes can be used <strong>once</strong> to sign in. They are shown only now. Write them down or print this page and keep it somewhere safe.
              </p>
              <ul className="mt-6 grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-4 font-mono text-sm text-slate-800">
                {recovery.map((c) => <li key={c}>{c}</li>)}
              </ul>
              <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                <button type="button" onClick={() => window.print()} className="btn-secondary"><Printer size={16} /> Print</button>
                <button type="button" onClick={() => navigate('/portal/login')} className="btn-primary flex-1">I saved them. Go to sign in</button>
              </div>
            </>
          )}
        </div>

        <p className="mt-6 text-center text-sm text-slate-500">
          Already registered? <Link to="/portal/login" className="font-semibold text-brand-700 hover:text-brand-800">Sign in</Link>
        </p>
      </div>
    </div>
  );
}
