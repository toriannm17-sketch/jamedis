import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Mail, Lock, Loader2, ShieldCheck, ArrowLeft } from 'lucide-react';
import api, { getErrorMessage, IS_DEMO } from '../api.js';
import Alert from '../components/Alert.jsx';
import CodeInput from '../components/CodeInput.jsx';

// Patient sign-in, in two steps: password, then a code from the authenticator app (every time).
export default function PortalLogin({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState(null); // challenge token after the password step
  const [code, setCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [recovery, setRecovery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const submitPassword = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { data } = await api.post('/api/portal/login', { email, password });
      setChallenge(data.challenge_token);
      setPassword('');
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to sign in. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  const submitCode = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const body = useRecovery ? { challenge_token: challenge, recovery_code: recovery } : { challenge_token: challenge, code };
      const { data } = await api.post('/api/portal/verify-2fa', body);
      onLogin(data);
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to verify the code.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6 py-12">
      <div className="w-full max-w-md">
        <div className="mb-8 flex items-center justify-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-600">
            <Activity size={24} className="text-white" />
          </div>
          <span className="text-xl font-bold tracking-wide text-brand-900">JAMEDIS</span>
        </div>

        <div className="card p-8">
          {!challenge ? (
            <>
              <h1 className="text-2xl font-semibold text-slate-900">Patient portal</h1>
              <p className="mt-2 text-sm text-slate-500">See the health information your doctor has shared with you.</p>
              {error && <div className="mt-6"><Alert>{error}</Alert></div>}
              <form onSubmit={submitPassword} className="mt-6 space-y-5">
                <div>
                  <label htmlFor="p_email" className="label">Email</label>
                  <div className="relative">
                    <Mail size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input id="p_email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="input pl-10" />
                  </div>
                </div>
                <div>
                  <label htmlFor="p_pw" className="label">Password</label>
                  <div className="relative">
                    <Lock size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input id="p_pw" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="input pl-10" />
                  </div>
                </div>
                <button type="submit" disabled={loading} className="btn-primary w-full">
                  {loading && <Loader2 size={18} className="animate-spin" />}
                  {loading ? 'Checking...' : 'Continue'}
                </button>
              </form>
              <p className="mt-6 text-center text-sm text-slate-500">
                First time here?{' '}
                <Link to="/portal/register" className="font-semibold text-brand-700 hover:text-brand-800">Create your account</Link>
              </p>
            </>
          ) : (
            <>
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><ShieldCheck size={24} /></div>
              <h1 className="mt-5 text-2xl font-semibold text-slate-900">2-step verification</h1>
              <p className="mt-2 text-sm text-slate-500">
                {useRecovery ? 'Enter one of the recovery codes you saved when you created your account.' : 'Open your authenticator app (Authy, Google Authenticator, Microsoft Authenticator) and enter the 6-digit code for JAMEDIS.'}
              </p>
              {error && <div className="mt-6"><Alert>{error}</Alert></div>}
              <form onSubmit={submitCode} className="mt-6 space-y-5">
                {useRecovery ? (
                  <div>
                    <label htmlFor="p_rec" className="label">Recovery code</label>
                    <input id="p_rec" required value={recovery} onChange={(e) => setRecovery(e.target.value)} placeholder="XXXXX-XXXXX" className="input text-center font-semibold tracking-widest" autoFocus />
                  </div>
                ) : (
                  <CodeInput id="p_code" label="Authenticator code" value={code} onChange={setCode} autoFocus />
                )}
                <button type="submit" disabled={loading || (!useRecovery && code.length !== 6)} className="btn-primary w-full">
                  {loading && <Loader2 size={18} className="animate-spin" />}
                  {loading ? 'Verifying...' : 'Verify and sign in'}
                </button>
              </form>
              <div className="mt-5 flex items-center justify-between text-sm">
                <button type="button" onClick={() => { setChallenge(null); setCode(''); setError(''); }} className="inline-flex items-center gap-1.5 font-medium text-slate-500 hover:text-slate-700"><ArrowLeft size={16} /> Back</button>
                <button type="button" onClick={() => { setUseRecovery((v) => !v); setError(''); }} className="font-medium text-brand-700 hover:text-brand-800">
                  {useRecovery ? 'Use my authenticator app' : 'Lost my phone? Use a recovery code'}
                </button>
              </div>
            </>
          )}
        </div>

        {IS_DEMO && !challenge && (
          <div className="mt-6 rounded-lg border border-slate-200 bg-white p-4 text-xs leading-relaxed text-slate-500">
            <p className="mb-1 font-semibold text-slate-700">Demo patient (password: Password123)</p>
            <p>jerome.thompson@example.com. The authenticator key is printed when you run <code>npm run db:seed</code>.</p>
          </div>
        )}

        <p className="mt-6 text-center text-sm text-slate-500">
          Hospital, clinic or pharmacy staff? <Link to="/login" className="font-semibold text-brand-700 hover:text-brand-800">Staff sign in</Link>
        </p>
      </div>
    </div>
  );
}
