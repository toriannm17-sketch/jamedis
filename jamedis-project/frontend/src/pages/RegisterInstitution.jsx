import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, AlertCircle, ArrowLeft, Building2, Mail, CheckCircle2, Loader2 } from 'lucide-react';
import api, { getErrorMessage } from '../api.js';

const ORG_TYPES = ['Public Hospital', 'Private Hospital', 'Clinic', 'Private Practice', 'Specialist', 'Pharmacy'];

const initialForm = {
  institution_name: '',
  registration_number: '',
  organisation_type: '',
  primary_doctor_name: '',
  contact_email: '',
  contact_phone: '',
  license_number: '',
  physical_address: '',
  password: '',
  confirm_password: '',
};

const inputCls =
  'w-full rounded-md border border-slate-400/70 bg-white px-3.5 py-2.5 text-sm text-brand-900 placeholder-slate-400 shadow-sm transition focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/30';

function Field({ id, label, hint, className = '', children }) {
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-brand-800">
        {label}
      </label>
      {children}
      {hint && <p className="mt-1.5 text-xs text-brand-600">{hint}</p>}
    </div>
  );
}

function Section({ title, description, children }) {
  return (
    <fieldset className="border-t border-slate-400/40 pt-8 first:border-t-0 first:pt-0">
      <legend className="sr-only">{title}</legend>
      <h2 className="text-base font-semibold text-brand-900">{title}</h2>
      <p className="mt-1 text-sm text-brand-600">{description}</p>
      <div className="mt-5 grid gap-5 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

export default function RegisterInstitution() {
  const [form, setForm] = useState(initialForm);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const update = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (form.password.length < 8 || !/[A-Za-z]/.test(form.password) || !/\d/.test(form.password)) {
      return setError('Password needs at least 8 characters with letters and numbers.');
    }
    if (form.password !== form.confirm_password) return setError('Passwords do not match.');

    setLoading(true);
    try {
      const { confirm_password, ...payload } = form;
      await api.post('/api/institutions/register', payload);
      setSubmitted(true);
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to submit the registration.'));
    } finally {
      setLoading(false);
    }
  };

  if (submitted) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6">
        <div className="w-full max-w-lg rounded-lg border border-slate-300 bg-white p-8 text-center shadow-sm">
          <CheckCircle2 size={40} className="mx-auto text-emerald-600" />
          <h1 className="mt-4 text-2xl font-semibold text-brand-900">Registration submitted for approval</h1>
          <p className="mt-3 text-sm text-brand-800">
            We will check your Ministry of Health registration number. Upon approval, a secure link will be emailed to you to access the Doctor's Portal.
          </p>
          <Link to="/" className="mt-6 inline-flex rounded-md bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-800">Back to home</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-brand-900">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-6">
          <Link to="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600">
              <Activity size={20} className="text-white" />
            </span>
            <span className="text-lg font-bold tracking-wide text-white">JAMEDIS</span>
          </Link>
          <Link to="/" className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-100 hover:text-white">
            <ArrowLeft size={16} /> Back to home
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-6 py-10">
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-brand-800 text-white">
            <Building2 size={24} />
          </span>
          <div>
            <h1 className="text-3xl font-semibold text-brand-900">Register an Institution / Pharmacy</h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-brand-800/80">
              Complete the form below to apply for access to JAMEDIS. Your details, including your Ministry of Health
              registration number, are reviewed before an account is activated.
            </p>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="mt-8 space-y-8 rounded-lg border border-slate-400/50 bg-white p-6 shadow-sm sm:p-10"
        >
          {error && (
            <div role="alert" className="flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              <AlertCircle size={18} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <Section title="Institution details" description="As registered with the Ministry of Health.">
            <Field id="institution_name" label="Institution Name" className="sm:col-span-2">
              <input
                id="institution_name"
                required
                value={form.institution_name}
                onChange={update('institution_name')}
                placeholder="e.g. Spanish Town Health Centre"
                className={inputCls}
              />
            </Field>
            <Field id="registration_number" label="Registration Number" hint="Assigned by the Ministry of Health (MOH).">
              <input
                id="registration_number"
                required
                value={form.registration_number}
                onChange={update('registration_number')}
                className={inputCls}
              />
            </Field>
            <Field id="organisation_type" label="Type of Organisation">
              <select
                id="organisation_type"
                required
                value={form.organisation_type}
                onChange={update('organisation_type')}
                className={inputCls}
              >
                <option value="" disabled>
                  Select a type
                </option>
                {ORG_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </Field>
            <Field id="physical_address" label="Physical Address" className="sm:col-span-2">
              <textarea
                id="physical_address"
                required
                rows={3}
                value={form.physical_address}
                onChange={update('physical_address')}
                placeholder="Street, town or city, parish"
                className={inputCls}
              />
            </Field>
          </Section>

          <Section title="Primary contact" description="The person we will contact about this application.">
            <Field id="primary_doctor_name" label="Primary Doctor Name" className="sm:col-span-2">
              <input
                id="primary_doctor_name"
                required
                value={form.primary_doctor_name}
                onChange={update('primary_doctor_name')}
                placeholder="Dr. Full Name"
                className={inputCls}
              />
            </Field>
            <Field id="contact_email" label="Contact Email">
              <input
                id="contact_email"
                type="email"
                required
                autoComplete="email"
                value={form.contact_email}
                onChange={update('contact_email')}
                placeholder="name@institution.gov.jm"
                className={inputCls}
              />
            </Field>
            <Field id="license_number" label="Professional licence number" hint="Required for pharmacies (Pharmacy Council). Optional for others." className="sm:col-span-2">
              <input id="license_number" value={form.license_number} onChange={update('license_number')} className={inputCls} />
            </Field>
            <Field id="contact_phone" label="Contact Phone">
              <input
                id="contact_phone"
                type="tel"
                required
                autoComplete="tel"
                value={form.contact_phone}
                onChange={update('contact_phone')}
                placeholder="876-000-0000"
                className={inputCls}
              />
            </Field>
          </Section>

          <Section title="Account security" description="You will use this password once your application is approved.">
            <Field id="password" label="Secure Password" hint="At least 8 characters.">
              <input
                id="password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={form.password}
                onChange={update('password')}
                className={inputCls}
              />
            </Field>
            <Field id="confirm_password" label="Confirm Password">
              <input
                id="confirm_password"
                type="password"
                required
                autoComplete="new-password"
                value={form.confirm_password}
                onChange={update('confirm_password')}
                className={inputCls}
              />
            </Field>
          </Section>

          <div className="flex items-start gap-3 rounded-md border border-slate-400/50 bg-brand-100/60 p-4">
            <Mail size={18} className="mt-0.5 shrink-0 text-brand-600" />
            <p className="text-sm text-brand-800">
              Upon approval, a secure link will be emailed to you to access the Doctor's Portal.
            </p>
          </div>

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Link
              to="/"
              className="inline-flex items-center justify-center rounded-md border border-slate-400 bg-white px-5 py-2.5 text-sm font-semibold text-brand-800 hover:bg-brand-100"
            >
              Cancel
            </Link>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 rounded-md bg-brand-600 px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-800 disabled:opacity-60"
            >
              {loading && <Loader2 size={16} className="animate-spin" />}
              {loading ? 'Submitting...' : 'Submit for approval'}
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
