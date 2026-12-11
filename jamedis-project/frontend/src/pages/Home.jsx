import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Building2,
  ClipboardCheck,
  HeartPulse,
  Lock,
  Pill,
  ScrollText,
  ShieldCheck,
  Smartphone,
  Stethoscope,
  UserCheck,
} from 'lucide-react';

function Feature({ icon: Icon, children, dark }) {
  return (
    <li className="flex items-start gap-3">
      <span
        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
          dark ? 'bg-brand-600/50 text-brand-100' : 'bg-brand-100 text-brand-600'
        }`}
      >
        <Icon size={16} />
      </span>
      <span className={`text-sm leading-relaxed ${dark ? 'text-brand-100' : 'text-brand-800'}`}>{children}</span>
    </li>
  );
}

export default function Home() {
  return (
    <div className="min-h-screen bg-slate-50">
      {/* Header */}
      <header className="bg-brand-900">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link to="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600">
              <Activity size={20} className="text-white" />
            </span>
            <span className="text-lg font-bold tracking-wide text-white">JAMEDIS</span>
          </Link>
          <nav className="flex items-center gap-2 text-sm font-medium">
            <Link
              to="/login"
              className="rounded-lg px-3 py-2 text-brand-100 transition hover:bg-white/10"
            >
              Doctor sign in
            </Link>
            <Link
              to="/portal/login"
              className="rounded-lg border border-slate-400/60 px-3 py-2 text-white transition hover:bg-white/10"
            >
              Patient portal
            </Link>
          </nav>
        </div>
      </header>

      {/* Hero */}
      <section className="bg-brand-900 pb-28 pt-12 sm:pt-16">
        <div className="mx-auto max-w-6xl px-6">
          <p className="inline-flex items-center gap-2 rounded-full bg-brand-800 px-3 py-1.5 text-xs font-medium text-brand-100">
            <ShieldCheck size={14} className="text-slate-400" />
            Secure, audited access to patient records
          </p>
          <h1 className="mt-6 max-w-3xl text-4xl font-semibold leading-tight text-white sm:text-5xl">
            One patient record that follows the patient across Jamaica's care teams.
          </h1>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-brand-100/80">
            JAMEDIS connects hospitals, clinics, pharmacies and patients, so the right information is in front of the
            right person at the point of care.
          </p>
        </div>
      </section>

      {/* Two columns */}
      <main className="mx-auto -mt-16 max-w-6xl px-6 pb-16">
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Doctors & institutions */}
          <section className="flex flex-col rounded-2xl bg-brand-800 p-8 shadow-lg" aria-labelledby="for-doctors">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-600 text-white">
              <Stethoscope size={24} />
            </div>
            <h2 id="for-doctors" className="mt-5 text-2xl font-semibold text-white">
              For Doctors &amp; Institutions
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-brand-100/80">
              Register your hospital, clinic, practice or pharmacy and give your team a single place to check patients in,
              review records and prove who accessed what.
            </p>

            <ul className="mt-6 space-y-4">
              <Feature icon={ClipboardCheck} dark>
                Check patients in by TRN and see only the records your institution is responsible for.
              </Feature>
              <Feature icon={ScrollText} dark>
                Every access is written to an audit log your administrators can review.
              </Feature>
              <Feature icon={Pill} dark>
                Share prescriptions and critical-illness summaries with nurses and pharmacists when it matters.
              </Feature>
              <Feature icon={Building2} dark>
                Institutions are approved against their Ministry of Health registration number.
              </Feature>
            </ul>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Link
                to="/register-institution"
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-brand-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-brand-700"
              >
                Register an Institution / Pharmacy
                <ArrowRight size={16} />
              </Link>
              <Link
                to="/login"
                className="text-sm font-medium text-brand-100 underline-offset-4 hover:underline"
              >
                Already registered? Sign in
              </Link>
            </div>
          </section>

          {/* Patients */}
          <section
            className="flex flex-col rounded-2xl border border-slate-400/40 bg-white p-8 shadow-lg"
            aria-labelledby="for-patients"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-100 text-brand-600">
              <HeartPulse size={24} />
            </div>
            <h2 id="for-patients" className="mt-5 text-2xl font-semibold text-brand-900">
              For Patients
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-brand-800/80">
              Your patient portal puts your health information in your hands, so you never have to repeat your history at
              every new clinic.
            </p>

            <ul className="mt-6 space-y-4">
              <Feature icon={UserCheck}>Keep your allergies and critical illnesses on file where care teams can see them.</Feature>
              <Feature icon={Lock}>Protected by 2-step verification with a code sent to your email or phone.</Feature>
              <Feature icon={Smartphone}>Sign in from your phone or computer, whenever you need your information.</Feature>
              <Feature icon={ShieldCheck}>See which institutions have checked you in.</Feature>
            </ul>

            <div className="mt-auto pt-8">
              <Link
                to="/portal/login"
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-brand-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-brand-800"
              >
                Patient Portal Login / Sign Up
                <ArrowRight size={16} />
              </Link>
            </div>
          </section>
        </div>
      </main>

      <footer className="border-t border-slate-400/40 py-6 text-center text-sm text-brand-600">
        JAMEDIS &middot; IT Capstone Project &middot; Prototype environment
      </footer>
    </div>
  );
}
