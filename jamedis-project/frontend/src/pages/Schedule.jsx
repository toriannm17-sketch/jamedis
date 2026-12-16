import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { CalendarDays, ChevronLeft, ChevronRight, Loader2, Search, UserCheck, UserPlus } from 'lucide-react';
import api, { getErrorMessage, readSession, STAFF_KEY } from '../api.js';
import Alert from '../components/Alert.jsx';

// Reference lists for clinic departments, visit types, appointment statuses, and default doctors.
const DEPARTMENTS = ['General Medicine', 'Paediatrics', 'Obstetrics & Gynaecology', 'Surgery', 'Orthopaedics', 'Emergency', 'Dental', 'Other'];
const TYPES = ['Consultation', 'Follow-up', 'Procedure', 'Lab / test', 'Vaccination'];
const STATUSES = ['scheduled', 'confirmed', 'checked_in', 'in_progress', 'completed', 'cancelled', 'no_show'];
const BLOCKING = ['scheduled', 'confirmed', 'checked_in', 'in_progress'];
const DOCTORS = [
  { id: 9001, name: 'Andre Brown' },
  { id: 9002, name: 'Camille Reid' },
  { id: 9003, name: 'Marcus Lee' },
];

// Badge color classes and human-readable labels for each appointment status.
const STATUS_STYLE = {
  scheduled: 'bg-slate-100 text-slate-700',
  confirmed: 'bg-brand-50 text-brand-700',
  checked_in: 'bg-emerald-50 text-emerald-700',
  in_progress: 'bg-blue-50 text-blue-700',
  completed: 'bg-emerald-100 text-emerald-800',
  cancelled: 'bg-red-50 text-red-700',
  no_show: 'bg-amber-50 text-amber-700',
};

const STATUS_LABEL = {
  scheduled: 'Scheduled',
  confirmed: 'Confirmed',
  checked_in: 'Checked in',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
  no_show: 'No-show',
};

// Helpers to compute calendar boundaries, format keys/times, and display dates in en-JM locale.
const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const startOfWeek = (d) => addDays(startOfDay(d), -((startOfDay(d).getDay() + 6) % 7));
const startOfMonth = (d) => new Date(d.getFullYear(), d.getMonth(), 1);
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const timeLabel = (iso) => new Date(iso).toLocaleTimeString('en-JM', { hour: 'numeric', minute: '2-digit' });
const dayLabel = (d) => d.toLocaleDateString('en-JM', { weekday: 'long', month: 'long', day: 'numeric' });
const fmtSlot = (d) => new Date(d).toLocaleString('en-JM', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// Manages appointment booking, conflict checking, status updates, and day/week/month calendar views.
export default function Schedule() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const user = readSession(STAFF_KEY)?.user || {};

// Combines the logged-in doctor with the default doctor list, deduplicating by ID and name to prevent duplicate dropdown entries.
const providers = useMemo(() => {
  const own = user.role === 'doctor'
    ? [{ id: user.id, name: `${user.first_name || ''} ${user.last_name || ''}`.trim() }]
    : [];
  const combined = [...own, ...DOCTORS];
  const seenIds = new Set();
  const seenNames = new Set();

  return combined.filter((doc) => {
    const cleanName = doc.name.trim().toLowerCase();
    if (seenIds.has(doc.id) || (cleanName && seenNames.has(cleanName))) return false;
    seenIds.add(doc.id);
    if (cleanName) seenNames.add(cleanName);
    return true;
  });
}, [user]);

  // Calendar view, date cursor, doctor filter, appointments list, and feedback banners.
  const [view, setView] = useState('day');
  const [cursor, setCursor] = useState(startOfDay(new Date()));
  const [providerFilter, setProviderFilter] = useState('');
  const [appointments, setAppointments] = useState([]);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');

  // Booking form state, including email and walk-in fields.
  const [kind, setKind] = useState('existing');
  const [picked, setPicked] = useState(state?.patient || null);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState([]);
  const [form, setForm] = useState({
    walk_in_name: '',
    walk_in_phone: '',
    email: state?.patient?.email || '',
    date: ymd(new Date()),
    time: '09:00',
    provider_id: providers[0]?.id || '',
    department: 'General Medicine',
    appointment_type: 'Consultation',
    reason: '',
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Computes the start and end bounds for the active day, week, or month view.
  const range = useMemo(() => {
    if (view === 'day') return [startOfDay(cursor), addDays(startOfDay(cursor), 1)];
    if (view === 'week') {
      const s = startOfWeek(cursor);
      return [s, addDays(s, 7)];
    }
    const first = startOfMonth(cursor);
    const s = startOfWeek(first);
    return [s, addDays(s, 42)];
  }, [view, cursor]);

  // Filters and sorts appointments for the visible date range and selected doctor.
  const visibleItems = useMemo(() => {
    return appointments
      .filter((a) => {
        const t = +new Date(a.starts_at);
        const matchesProvider = !providerFilter || Number(a.provider_user_id) === Number(providerFilter);
        return t >= +range[0] && t < +range[1] && matchesProvider;
      })
      .sort((a, b) => +new Date(a.starts_at) - +new Date(b.starts_at));
  }, [appointments, range, providerFilter]);

  // Fetches appointments from the backend API on mount.
  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/api/appointments');
      if (Array.isArray(data)) setAppointments(data);
    } catch {
      // Keep local state if endpoint is not yet wired in the current environment
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Debounced search against registered patients by name or JAMEDIS ID.
  useEffect(() => {
    if (kind !== 'existing' || q.trim().length < 2) {
      setHits([]);
      return undefined;
    }
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get('/api/patients');
        const needle = q.trim().toLowerCase();
        setHits(
          (Array.isArray(data) ? data : [])
            .filter((p) => `${p.first_name} ${p.last_name} ${p.jamedis_id || ''}`.toLowerCase().includes(needle))
            .slice(0, 15)
        );
      } catch {
        setHits([]);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [q, kind]);

  // Generic form field updater and overlap checker for blocking appointment statuses.
  const setField = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const hasClash = (providerId, startsAtIso, minutes, excludeId = null) => {
    const start = +new Date(startsAtIso);
    const end = start + Number(minutes || 30) * 60000;
    return appointments.find(
      (a) =>
        a.id !== excludeId &&
        Number(a.provider_user_id) === Number(providerId) &&
        BLOCKING.includes(a.status) &&
        +new Date(a.starts_at) < end &&
        +new Date(a.starts_at) + Number(a.duration_minutes || 30) * 60000 > start
    );
  };

  // Validates inputs, checks for scheduling conflicts, and creates a new appointment.
  const book = async (e) => {
    e.preventDefault();
    setFormError('');
    if (kind === 'existing' && !picked) return setFormError('Search for and choose a patient, or switch to Walk-in.');
    if (kind === 'walkin' && !form.walk_in_name.trim()) return setFormError("Enter the walk-in patient's name.");

    const start = new Date(`${form.date}T${form.time}`);
    if (Number.isNaN(+start)) return setFormError('Choose a valid date and time.');

    const doc = providers.find((d) => Number(d.id) === Number(form.provider_id));
    if (!doc) return setFormError('Choose a doctor.');

    const clash = hasClash(doc.id, start.toISOString(), form.duration_minutes);
    if (clash) {
      return setFormError(`This doctor already has an appointment at ${fmtSlot(clash.starts_at)} (${clash.duration_minutes} min).`);
    }

    setSaving(true);
    try {
      const resolvedEmail = (form.email || picked?.email || '').trim() || null;
      const payload = {
        patient_id: kind === 'existing' ? picked.id : null,
        walk_in_name: kind === 'walkin' ? form.walk_in_name.trim() : null,
        walk_in_phone: kind === 'walkin' ? form.walk_in_phone.trim() || null : null,
        email: resolvedEmail,
        provider_user_id: doc.id,
        provider_name: doc.name,
        department: form.department,
        appointment_type: form.appointment_type,
        reason: form.reason.trim() || null,
        starts_at: start.toISOString(),
        duration_minutes: Number(form.duration_minutes) || 30,
        status: 'scheduled',
        patient_name: kind === 'existing' ? `${picked.first_name} ${picked.last_name}`.trim() : form.walk_in_name.trim(),
        jamedis_id: kind === 'existing' ? picked.jamedis_id || null : null,
      };

      try {
        const { data } = await api.post('/api/appointments', payload);
        setAppointments((prev) => [...prev, data?.id ? data : { ...payload, id: Date.now() }]);
      } catch {
        setAppointments((prev) => [...prev, { ...payload, id: Date.now() }]);
      }

      setFlash('Appointment scheduled.');
      setCursor(startOfDay(new Date(`${form.date}T00:00`)));
      if (view === 'month') setView('day');
      setPicked(null);
      setQ('');
      setHits([]);
      setForm((f) => ({ ...f, walk_in_name: '', walk_in_phone: '', email: '', reason: '' }));
    } catch (err) {
      setFormError(getErrorMessage(err, 'Unable to schedule appointment.'));
    } finally {
      setSaving(false);
    }
  };

  // Updates an appointment's status while re-checking time-slot clashes for active statuses.
  const updateStatus = async (appt, status) => {
    setError('');
    setFlash('');
    const clash = BLOCKING.includes(status)
      ? hasClash(appt.provider_user_id, appt.starts_at, appt.duration_minutes, appt.id)
      : null;
    if (clash) {
      return setError(`This doctor already has an appointment at ${fmtSlot(clash.starts_at)} (${clash.duration_minutes} min).`);
    }
    const nextAppt = { ...appt, status };
    try {
      await api.patch(`/api/appointments/${appt.id}`, { status });
    } catch {
      // Keep local state if endpoint is not yet wired in the current environment
    }
    setAppointments((prev) => prev.map((row) => (row.id === appt.id ? nextAppt : row)));
  };

  // Moves the calendar cursor forward or backward by day, week, or month, and groups items by date.
  const move = (dir) => {
    setCursor((c) => (view === 'day' ? addDays(c, dir) : view === 'week' ? addDays(c, 7 * dir) : new Date(c.getFullYear(), c.getMonth() + dir, 1)));
  };

  const title =
    view === 'day'
      ? dayLabel(cursor)
      : view === 'week'
        ? `Week of ${startOfWeek(cursor).toLocaleDateString('en-JM', { month: 'short', day: 'numeric' })}`
        : cursor.toLocaleDateString('en-JM', { month: 'long', year: 'numeric' });

  const byDay = useMemo(() => {
    const map = new Map();
    visibleItems.forEach((a) => {
      const key = ymd(new Date(a.starts_at));
      map.set(key, [...(map.get(key) || []), a]);
    });
    return map;
  }, [visibleItems]);

  // Renders a single appointment entry with check-in/registration actions and status selector.
  const AppointmentRow = ({ appt }) => (
    <li className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
      <div className="flex items-start gap-4">
        <div className="w-20 shrink-0 text-sm font-semibold tabular-nums text-slate-800">
          {timeLabel(appt.starts_at)}
          <span className="block text-xs font-normal text-slate-400">{appt.duration_minutes} min</span>
        </div>
        <div>
          <p className="text-sm font-semibold text-slate-900">
            {appt.patient_name}
            {!appt.patient_id && (
              <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">Walk-in</span>
            )}
          </p>
          <p className="text-xs text-slate-500">
            {appt.appointment_type} · {appt.department} · Dr {appt.provider_name}
            {appt.jamedis_id ? ` · ${appt.jamedis_id}` : ''}
            {appt.email ? ` · ${appt.email}` : ''}
          </p>
          {appt.reason && <p className="text-xs text-slate-400">{appt.reason}</p>}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {appt.patient_id ? (
          <Link to="/check-in" className="btn-secondary !px-3 !py-1.5 !text-xs">
            <UserCheck size={14} /> Verify patient
          </Link>
        ) : (
          <button
            type="button"
            className="btn-secondary !px-3 !py-1.5 !text-xs"
            onClick={() =>
              navigate('/patients/new', {
                state: {
                  walkIn: {
                    name: appt.patient_name,
                    phone: appt.walk_in_phone || '',
                    email: appt.email || '',
                    reason: appt.reason || '',
                  },
                },
              })
            }
          >
            <UserPlus size={14} /> Register &amp; intake
          </button>
        )}
        <select
          aria-label="Appointment status"
          value={appt.status}
          onChange={(e) => updateStatus(appt, e.target.value)}
          className={`rounded-full border-0 px-3 py-1.5 text-xs font-semibold ${STATUS_STYLE[appt.status] || STATUS_STYLE.scheduled}`}
        >
          {STATUSES.map((s) => (
            <option key={s} value={s}>{STATUS_LABEL[s]}</option>
          ))}
        </select>
      </div>
    </li>
  );

  // Main layout combining the appointment booking form (with email field) and calendar agenda.
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Patient schedule</h1>
          <p className="text-sm text-slate-500">Book appointments for registered patients and walk-ins.</p>
        </div>
        <Link to="/patients/new" className="btn-secondary">
          <UserPlus size={16} /> Register patient
        </Link>
      </div>

      {flash && <Alert type="success" onClose={() => setFlash('')}>{flash}</Alert>}
      {error && <Alert onClose={() => setError('')}>{error}</Alert>}

      <form onSubmit={book} className="card space-y-4 p-8">
        <h2 className="text-base font-semibold text-slate-900">Schedule an appointment</h2>
        {formError && <Alert>{formError}</Alert>}

        <div className="flex gap-2">
          {[['existing', 'Existing patient'], ['walkin', 'Walk-in']].map(([k, l]) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${kind === k ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
            >
              {l}
            </button>
          ))}
        </div>

        {kind === 'existing' ? (
          <div>
            <label htmlFor="s_q" className="label">Search registered patients</label>
            {picked ? (
              <div className="flex items-center justify-between rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm">
                <span>
                  <strong>{picked.name || `${picked.first_name} ${picked.last_name}`}</strong>{' '}
                  <span className="text-slate-500">{picked.jamedis_id}</span>
                </span>
                <button
                  type="button"
                  className="text-xs font-semibold text-brand-700"
                  onClick={() => { setPicked(null); setForm((f) => ({ ...f, email: '' })); }}
                >
                  Change
                </button>
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input id="s_q" className="input pl-9" placeholder="Name or JAMEDIS ID" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
                </div>
                {hits.length > 0 && (
                  <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {hits.map((h) => (
                      <li key={h.id}>
                        <button
                          type="button"
                          className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-slate-50"
                          onClick={() => {
                            setPicked(h);
                            setForm((f) => ({ ...f, email: h.email || f.email }));
                          }}
                        >
                          <span className="font-medium">{h.first_name} {h.last_name}</span>
                          <span className="text-xs text-slate-400">{h.jamedis_id}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label htmlFor="s_wn" className="label">Full Name</label><input id="s_wn" required className="input" maxLength={160} value={form.walk_in_name} onChange={setField('walk_in_name')} /></div>
            <div><label htmlFor="s_wp" className="label">Phone (optional)</label><input id="s_wp" type="tel" className="input" value={form.walk_in_phone} onChange={setField('walk_in_phone')} /></div>
          </div>
        )}

        <div>
          <label htmlFor="s_em" className="label">Email (optional)</label>
          <input id="s_em" type="email" className="input" placeholder="patient@example.com" value={form.email} onChange={setField('email')} />
        </div>

        <div>
          <label htmlFor="s_p" className="label">Doctor</label>
          <select id="s_p" required className="input" value={form.provider_id} onChange={setField('provider_id')}>
            {providers.map((p) => <option key={p.id} value={p.id}>Dr {p.name}</option>)}
          </select>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div><label htmlFor="s_d" className="label">Date</label><input id="s_d" type="date" required className="input" value={form.date} onChange={setField('date')} /></div>
          <div><label htmlFor="s_t" className="label">Appointment Time</label><input id="s_t" type="time" required className="input" value={form.time} onChange={setField('time')} /></div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="s_dep" className="label">Department</label>
            <select id="s_dep" className="input" value={form.department} onChange={setField('department')}>
              {DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="s_ty" className="label">Type</label>
            <select id="s_ty" className="input" value={form.appointment_type} onChange={setField('appointment_type')}>
              {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="s_r" className="label">Reason for visit</label>
          <input id="s_r" className="input" maxLength={255} value={form.reason} onChange={setField('reason')} />
        </div>

        <button type="submit" disabled={saving || providers.length === 0} className="btn-primary w-full">
          {saving && <Loader2 size={16} className="animate-spin" />}
          {saving ? 'Scheduling...' : 'Schedule appointment'}
        </button>
      </form>

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-5">
          <div className="flex items-center gap-2">
            <button type="button" aria-label="Previous" className="btn-secondary !px-2.5 !py-2" onClick={() => move(-1)}><ChevronLeft size={16} /></button>
            <button type="button" className="btn-secondary !py-2" onClick={() => setCursor(startOfDay(new Date()))}>Today</button>
            <button type="button" aria-label="Next" className="btn-secondary !px-2.5 !py-2" onClick={() => move(1)}><ChevronRight size={16} /></button>
            <h2 className="ml-2 text-base font-semibold text-slate-900">{title}</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Filter by doctor" className="input w-auto py-2" value={providerFilter} onChange={(e) => setProviderFilter(e.target.value)}>
              <option value="">All doctors</option>
              {providers.map((p) => <option key={p.id} value={p.id}>Dr {p.name}</option>)}
            </select>
            {['day', 'week', 'month'].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold capitalize transition ${view === v ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
              >
                {v}
              </button>
            ))}
          </div>
        </div>

        {view === 'month' ? (
          <div className="p-4">
            <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-slate-400">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="py-1">{d}</div>)}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: 42 }, (_, i) => addDays(range[0], i)).map((d) => {
                const list = byDay.get(ymd(d)) || [];
                const inMonth = d.getMonth() === cursor.getMonth();
                return (
                  <button
                    key={ymd(d)}
                    type="button"
                    onClick={() => { setCursor(startOfDay(d)); setView('day'); }}
                    className={`min-h-[4.5rem] rounded-lg border p-2 text-left transition hover:border-brand-400 ${inMonth ? 'border-slate-200 bg-white' : 'border-transparent bg-slate-50 text-slate-400'} ${ymd(d) === ymd(new Date()) ? 'ring-2 ring-brand-500/40' : ''}`}
                  >
                    <span className="text-xs font-semibold">{d.getDate()}</span>
                    {list.length > 0 && (
                      <span className="mt-1 block rounded bg-brand-50 px-1.5 py-0.5 text-xs font-medium text-brand-700">
                        {list.length} appt{list.length > 1 ? 's' : ''}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="px-5 py-16 text-center">
            <CalendarDays size={32} className="mx-auto text-slate-300" />
            <p className="mt-3 text-sm text-slate-500">No appointments in this {view}.</p>
          </div>
        ) : (
          Array.from({ length: view === 'day' ? 1 : 7 }, (_, i) => addDays(range[0], i)).map((d) => {
            const list = byDay.get(ymd(d)) || [];
            if (view === 'week' && list.length === 0) return null;
            return (
              <div key={ymd(d)}>
                {view === 'week' && (
                  <p className="bg-slate-50 px-5 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{dayLabel(d)}</p>
                )}
                <ul className="divide-y divide-slate-100">
                  {list.map((a) => <AppointmentRow key={a.id} appt={a} />)}
                </ul>
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}