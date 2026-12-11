import { Link } from 'react-router-dom';
import { ArrowLeft, HeartPulse, LogIn, UserPlus, ShieldCheck } from 'lucide-react';

// Landing page for patients. The real sign-in and account creation (with authenticator-app 2FA)
// live in PortalLogin.jsx (/portal/login) and PortalRegister.jsx (/portal/register).
export default function PatientPortal() {
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="mx-auto flex h-20 max-w-5xl items-center justify-between px-6">
        <Link to="/" className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600 text-white"><HeartPulse size={22} /></span>
          <span className="text-lg font-bold tracking-wide text-brand-900">JAMEDIS</span>
        </Link>
        <Link to="/" className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 hover:text-brand-900"><ArrowLeft size={16} /> Back to home</Link>
      </header>

      <main className="mx-auto max-w-2xl px-6 pb-16 text-center">
        <h1 className="text-3xl font-semibold text-brand-900">Patient Portal</h1>
        <p className="mt-2 text-brand-600">Your health information, safe and in your hands.</p>

        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <Link to="/portal/login" className="rounded-2xl border border-slate-200 bg-white p-6 text-left shadow-sm transition hover:border-brand-400">
            <LogIn className="text-brand-600" />
            <h2 className="mt-3 text-lg font-semibold text-brand-900">Login</h2>
            <p className="mt-1 text-sm text-slate-600">Password, then a code from your authenticator app.</p>
          </Link>
          <Link to="/portal/register" className="rounded-2xl border border-slate-200 bg-white p-6 text-left shadow-sm transition hover:border-brand-400">
            <UserPlus className="text-brand-600" />
            <h2 className="mt-3 text-lg font-semibold text-brand-900">Create Account</h2>
            <p className="mt-1 text-sm text-slate-600">Use the JAMEDIS ID and claim code your clinic gave you.</p>
          </Link>
        </div>

        <p className="mt-8 flex items-center justify-center gap-2 text-sm text-slate-500">
          <ShieldCheck size={16} /> Protected by 2-step verification every time you sign in.
        </p>
      </main>
    </div>
  );
}
