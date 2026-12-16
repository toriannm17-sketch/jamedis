import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Mail, Lock, Eye, EyeOff, Loader2, AlertCircle, ArrowLeft, ShieldCheck } from 'lucide-react';
import CodeInput from '../components/CodeInput.jsx';
import api, { getErrorMessage } from '../api.js';

export default function Login({ onLogin }) {
  const [mode, setMode] = useState('login'); // 'login' | 'forgot'
  const [challenge, setChallenge] = useState(null); // set after the password step: { token, maskedEmail }
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Step 1: email + password. The server then emails a 6-digit code.
  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { data } = await api.post('/api/auth/login', { email, password });
      setChallenge({ token: data.challenge_token, maskedEmail: data.masked_email });
      setPassword('');
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to sign in. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  // Step 2: the emailed code. On success the server returns the session token.
  const handleVerify = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { data } = await api.post('/api/auth/verify-2fa', { challenge_token: challenge.token, code });
      onLogin(data);
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to verify the code.'));
    } finally {
      setLoading(false);
    }
  };

  const resend = async () => {
    setError('');
    setNotice('');
    try {
      const { data } = await api.post('/api/auth/resend-2fa', { challenge_token: challenge.token });
      setNotice(data.message);
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to send a new code.'));
    }
  };

  const switchMode = (next) => {
    setMode(next);
    setError('');
  };

  return (
    <div className="flex min-h-screen">
      {/* Brand panel */}
      <div className="hidden w-1/2 flex-col justify-between bg-brand-900 p-12 text-brand-100 lg:flex">
        <Link to="/" aria-label="JAMEDIS home" className="flex w-fit items-center gap-2.5 rounded-lg">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/10">
            <Activity size={24} className="text-brand-200" />
          </div>
          <span className="text-xl font-bold tracking-wide text-white">JAMEDIS</span>
        </Link>

        <div className="max-w-md">
          <h1 className="text-4xl font-semibold leading-tight text-white">
            One patient record, shared safely across Jamaica's care teams.
          </h1>
          <p className="mt-5 text-base leading-relaxed text-brand-100/80">
            Check patients in, see only the records your institution is responsible for, and keep a clear audit trail of
            every access.
          </p>
        </div>

        <p className="text-sm text-brand-100/60">2026 JAMEDIS Jamaica Medical Information System. All rights reserved.</p>
      </div>

      {/* Form panel */}
      <div className="flex w-full items-center justify-center px-6 py-12 lg:w-1/2">
        <div className="w-full max-w-md">
          <Link to="/" aria-label="JAMEDIS home" className="mb-8 flex w-fit items-center gap-2.5 rounded-lg lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-600">
              <Activity size={24} className="text-white" />
            </div>
            <span className="text-xl font-bold tracking-wide text-brand-900">JAMEDIS</span>
          </Link>

          {challenge ? (
            <>
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                <ShieldCheck size={24} />
              </div>
              <h2 className="mt-5 text-2xl font-semibold text-slate-900">Check your email</h2>
              <p className="mt-2 text-sm text-slate-500">
                We sent a 6-digit code to <strong>{challenge.maskedEmail}</strong>. It expires in 10 minutes.
              </p>
              {error && <div role="alert" className="mt-6 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"><AlertCircle size={18} className="mt-0.5 shrink-0" /><span>{error}</span></div>}
              {notice && <p className="mt-6 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
              <form onSubmit={handleVerify} className="mt-6 space-y-5">
                <CodeInput id="login_code" label="Verification code" value={code} onChange={setCode} autoFocus />
                <button type="submit" disabled={loading || code.length !== 6} className="btn-primary w-full">
                  {loading && <Loader2 size={18} className="animate-spin" />}
                  {loading ? 'Verifying...' : 'Verify and sign in'}
                </button>
              </form>
              <div className="mt-5 flex items-center justify-between text-sm">
                <button type="button" onClick={() => { setChallenge(null); setCode(''); setError(''); setNotice(''); }} className="inline-flex items-center gap-1.5 font-medium text-slate-500 hover:text-slate-700"><ArrowLeft size={16} /> Start again</button>
                <button type="button" onClick={resend} className="font-medium text-brand-700 hover:text-brand-800">Send a new code</button>
              </div>
            </>
          ) : mode === 'login' ? (
            <>
              <h2 className="text-2xl font-semibold text-slate-900">Sign in to your account</h2>
              <p className="mt-2 text-sm text-slate-500">Use your institution email address.</p>

              {error && (
                <div role="alert" className="mt-6 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                  <AlertCircle size={18} className="mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleLogin} className="mt-6 space-y-5">
                <div>
                  <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-slate-700">
                    Email
                  </label>
                  <div className="relative">
                    <Mail size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      id="email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@hospital.gov.jm"
                      className="input pl-10"
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label htmlFor="password" className="block text-sm font-medium text-slate-700">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => switchMode('forgot')}
                      className="text-sm font-medium text-brand-700 hover:text-brand-800"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="input pl-10 pr-11"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </div>

                <button type="submit" disabled={loading} className="btn-primary w-full">
                  {loading && <Loader2 size={18} className="animate-spin" />}
                  {loading ? 'Signing in...' : 'Sign in'}
                </button>
              </form>

              <div className="mt-6 space-y-2 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
                <p>
                  <span className="font-semibold text-slate-800">Joining an institution already on JAMEDIS?</span>{' '}
                  <Link to="/signup" className="font-semibold text-brand-700 hover:text-brand-800">Create a staff account</Link>
                  <span className="block text-xs text-slate-500">An administrator at your institution approves it.</span>
                </p>
                <p>
                  <span className="font-semibold text-slate-800">Is your hospital, clinic or pharmacy new to JAMEDIS?</span>{' '}
                  <Link to="/register-institution" className="font-semibold text-brand-700 hover:text-brand-800">Register your institution</Link>
                  <span className="block text-xs text-slate-500">Reviewed by the JAMEDIS team before anyone can sign in.</span>
                </p>
              </div>

              <p className="mt-3 text-center text-sm text-slate-500">
                Are you a patient?{' '}
                <Link to="/portal/login" className="font-semibold text-brand-700 hover:text-brand-800">
                  Open the patient portal
                </Link>
              </p>

              <div className="mt-8 rounded-lg border border-slate-200 bg-white p-4 text-xs leading-relaxed text-slate-500">
                <p className="mb-1 font-semibold text-slate-700">Demo accounts (password: Password123)</p>
                <p>admin@ &middot; doctor@ &middot; nurse@ &middot; pharmacist@ &middot; superadmin@ (all @jamedis.com)</p>
                <p className="mt-1">After the password, the email code is printed in the API terminal (demo mode).</p>
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-700"
              >
                <ArrowLeft size={16} /> Back to sign in
              </button>
              <h2 className="text-2xl font-semibold text-slate-900">Reset your password</h2>
              <p className="mt-2 text-sm text-slate-500">
                JAMEDIS does not send reset emails. Ask the administrator at your institution to set a new password for
                you. After you sign in you can choose your own under <strong>My account</strong>.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
