import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Pill, ClipboardCheck, MessageSquare, UserPlus, RefreshCw, Clock, Users } from 'lucide-react';
import api, { getErrorMessage } from '../api.js';
import Alert from '../components/Alert.jsx';
import { calcAge, formatDateTime } from '../utils.js';

// The pharmacy desk: patients verified at this pharmacy who are still inside the access window.
export default function PharmacyDashboard({ user }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [stats, setStats] = useState(null);
  const [patients, setPatients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [s, p] = await Promise.all([api.get('/api/dashboard/stats'), api.get('/api/pharmacy/patients')]);
      setStats(s.data);
      setPatients(p.data);
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to load the pharmacy desk.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (location.state?.flash) navigate(location.pathname, { replace: true, state: null });
  }, [location, navigate]);

  const cards = [
    { icon: Users, label: 'Verified patients', value: patients.length, hint: 'Currently checked in here', tone: 'bg-brand-50 text-brand-700' },
    { icon: ClipboardCheck, label: 'Dispensed today', value: stats?.dispensed_today ?? 0, hint: 'By your pharmacy', tone: 'bg-emerald-50 text-emerald-700' },
    { icon: MessageSquare, label: 'Open questions', value: stats?.open_queries ?? 0, hint: 'Conversations with prescribers', tone: 'bg-amber-50 text-amber-700', to: '/queries' },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Pharmacy desk</h1>
          <p className="mt-1 text-sm text-slate-500">{user.institution_name}. You can view and dispense prescriptions for verified patients only.</p>
        </div>
        <div className="flex gap-3">
          <button type="button" onClick={load} className="btn-secondary"><RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Refresh</button>
          <Link to="/check-in" className="btn-primary"><UserPlus size={16} /> Verify a patient</Link>
        </div>
      </div>

      {error && <Alert>{error}</Alert>}

      <section className="grid gap-5 sm:grid-cols-3">
        {cards.map(({ icon: Icon, label, value, hint, tone, to }) => {
          const body = (
            <div className="card h-full p-5">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-slate-500">{label}</p>
                <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${tone}`}><Icon size={20} /></div>
              </div>
              <p className="mt-3 text-3xl font-semibold text-slate-900">{loading ? '...' : value}</p>
              <p className="mt-1 text-xs text-slate-500">{hint}</p>
            </div>
          );
          return to ? <Link key={label} to={to}>{body}</Link> : <div key={label}>{body}</div>;
        })}
      </section>

      <section className="card">
        <div className="border-b border-slate-200 p-5">
          <h2 className="text-base font-semibold text-slate-900">Verified patients</h2>
          <p className="mt-1 text-xs text-slate-500">Access to a patient ends automatically a few hours after verification.</p>
        </div>
        {loading ? (
          <div className="space-y-3 p-5">{[0, 1, 2].map((i) => <div key={i} className="h-12 animate-pulse rounded-lg bg-slate-100" />)}</div>
        ) : patients.length === 0 ? (
          <div className="px-5 py-14 text-center">
            <Pill size={32} className="mx-auto text-slate-300" />
            <p className="mt-3 text-sm font-medium text-slate-700">No verified patients right now</p>
            <p className="mt-1 text-sm text-slate-500">When a patient arrives, search for them and verify with their code.</p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {patients.map((p) => (
              <li key={p.id}>
                <Link to={`/pharmacy/patients/${p.id}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 hover:bg-slate-50">
                  <div>
                    <p className="font-medium text-slate-900">{p.first_name} {p.last_name} <span className="text-xs font-normal text-slate-400">({calcAge(p.date_of_birth)} yrs)</span></p>
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500"><Clock size={12} /> Verified {formatDateTime(p.checked_in_at)}{p.expires_at ? ` · access until ${formatDateTime(p.expires_at)}` : ''}</p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${p.pending_prescriptions ? 'bg-brand-50 text-brand-700' : 'bg-slate-100 text-slate-500'}`}>
                    {p.pending_prescriptions} prescription{p.pending_prescriptions === 1 ? '' : 's'} ready
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
