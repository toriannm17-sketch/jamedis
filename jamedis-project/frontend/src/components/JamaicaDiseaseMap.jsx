import { useMemo, useState } from 'react';
import { MapPin, TrendingUp, TrendingDown, Minus, Activity } from 'lucide-react';

const PARISHES = [
  { id: 'hanover', code: 'JM09', name: 'Hanover', rha: 'Western', cases: { dengue: 24, respiratory: 41, gastro: 18 }, trend: { dengue: 14, respiratory: -4, gastro: 6 }, series: [14, 16, 18, 21, 24] },
  { id: 'westmoreland', code: 'JM10', name: 'Westmoreland', rha: 'Western', cases: { dengue: 39, respiratory: 58, gastro: 29 }, trend: { dengue: 22, respiratory: 5, gastro: 11 }, series: [22, 25, 29, 34, 39] },
  { id: 'st-james', code: 'JM08', name: 'St. James', rha: 'Western', cases: { dengue: 54, respiratory: 86, gastro: 37 }, trend: { dengue: 19, respiratory: 9, gastro: -2 }, series: [34, 38, 42, 48, 54] },
  { id: 'trelawny', code: 'JM07', name: 'Trelawny', rha: 'Western', cases: { dengue: 21, respiratory: 36, gastro: 15 }, trend: { dengue: 8, respiratory: -6, gastro: 3 }, series: [15, 17, 18, 20, 21] },
  { id: 'st-elizabeth', code: 'JM11', name: 'St. Elizabeth', rha: 'Southern', cases: { dengue: 33, respiratory: 49, gastro: 22 }, trend: { dengue: 12, respiratory: 2, gastro: 7 }, series: [21, 24, 26, 29, 33] },
  { id: 'manchester', code: 'JM12', name: 'Manchester', rha: 'Southern', cases: { dengue: 28, respiratory: 52, gastro: 19 }, trend: { dengue: 5, respiratory: 8, gastro: -5 }, series: [22, 24, 25, 27, 28] },
  { id: 'clarendon', code: 'JM13', name: 'Clarendon', rha: 'Southern', cases: { dengue: 47, respiratory: 74, gastro: 34 }, trend: { dengue: 16, respiratory: 4, gastro: 13 }, series: [29, 33, 37, 42, 47] },
  { id: 'st-ann', code: 'JM06', name: 'St. Ann', rha: 'North-East', cases: { dengue: 31, respiratory: 61, gastro: 24 }, trend: { dengue: 10, respiratory: 12, gastro: 1 }, series: [22, 24, 27, 29, 31] },
  { id: 'st-mary', code: 'JM05', name: 'St. Mary', rha: 'North-East', cases: { dengue: 26, respiratory: 44, gastro: 17 }, trend: { dengue: 7, respiratory: -3, gastro: 4 }, series: [19, 21, 22, 24, 26] },
  { id: 'portland', code: 'JM04', name: 'Portland', rha: 'North-East', cases: { dengue: 19, respiratory: 33, gastro: 14 }, trend: { dengue: -2, respiratory: 6, gastro: 0 }, series: [21, 20, 20, 19, 19] },
  { id: 'st-catherine', code: 'JM14', name: 'St. Catherine', rha: 'South-East', cases: { dengue: 88, respiratory: 129, gastro: 56 }, trend: { dengue: 25, respiratory: 11, gastro: 15 }, series: [52, 60, 69, 78, 88] },
  { id: 'st-andrew', code: 'JM02', name: 'St. Andrew', rha: 'South-East', cases: { dengue: 74, respiratory: 106, gastro: 44 }, trend: { dengue: 24, respiratory: 12, gastro: 8 }, series: [44, 51, 58, 66, 74] },
  { id: 'kingston', code: 'JM01', name: 'Kingston', rha: 'South-East', cases: { dengue: 48, respiratory: 66, gastro: 29 }, trend: { dengue: 29, respiratory: 15, gastro: 10 }, series: [28, 32, 37, 42, 48] },
  { id: 'st-thomas', code: 'JM03', name: 'St. Thomas', rha: 'South-East', cases: { dengue: 36, respiratory: 47, gastro: 25 }, trend: { dengue: 18, respiratory: 3, gastro: 8 }, series: [22, 25, 28, 32, 36] },
];

const CONDITIONS = [
  { id: 'dengue', label: 'Dengue-like Illness' },
  { id: 'respiratory', label: 'Acute Respiratory' },
  { id: 'gastro', label: 'Gastroenteritis' },
];

function Sparkline({ values }) {
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = Math.max(max - min, 1);
  const points = values
    .map((val, idx) => {
      const x = (idx / (values.length - 1)) * 76 + 2;
      const y = 24 - ((val - min) / span) * 18;
      return `${x},${y}`;
    })
    .join(' ');

  return (
    <svg viewBox="0 0 80 28" className="h-7 w-20 overflow-visible" aria-hidden="true">
      <polyline
        fill="none"
        stroke="rgb(var(--brand-600))"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

function TrendBadge({ delta }) {
  if (delta > 5) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">
        <TrendingUp size={12} /> +{delta}%
      </span>
    );
  }
  if (delta < -2) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
        <TrendingDown size={12} /> {delta}%
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">
      <Minus size={12} /> {delta > 0 ? `+${delta}%` : `${delta}%`}
    </span>
  );
}

export default function JamaicaDiseaseMap() {
  const [condition, setCondition] = useState('dengue');
  const [timeframe, setTimeframe] = useState('4w');
  const [selectedId, setSelectedId] = useState('kingston');

  const multiplier = timeframe === '8w' ? 1.85 : timeframe === '2w' ? 0.55 : 1;

  const rows = useMemo(() => {
    return PARISHES.map((p) => {
      const scaledCases = Math.round(p.cases[condition] * multiplier);
      const delta = p.trend[condition];
      const level = scaledCases >= 60 ? 'High' : scaledCases >= 30 ? 'Moderate' : 'Low';
      return { ...p, scaledCases, delta, level };
    });
  }, [condition, multiplier]);

  const selected = rows.find((r) => r.id === selectedId) || rows[0];
  const totalCases = rows.reduce((sum, r) => sum + r.scaledCases, 0);
  const risingCount = rows.filter((r) => r.delta > 5).length;

  return (
    <section className="card p-6 space-y-6" aria-label="Jamaica parish disease trends map">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Activity size={18} className="text-brand-600" />
            <h2 className="text-lg font-semibold text-slate-900">Jamaica Parish Disease Trends</h2>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Illustrative report preview across all 14 parishes of Jamaica · Click any parish card or row to inspect trends.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <select
            aria-label="Condition"
            value={condition}
            onChange={(e) => setCondition(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm"
          >
            {CONDITIONS.map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </select>

          <select
            aria-label="Timeframe"
            value={timeframe}
            onChange={(e) => setTimeframe(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm"
          >
            <option value="2w">Last 2 weeks</option>
            <option value="4w">Last 4 weeks</option>
            <option value="8w">Last 8 weeks</option>
          </select>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <p className="text-xs font-medium text-slate-500">Reported Cases ({timeframe})</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900">{totalCases}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <p className="text-xs font-medium text-slate-500">Parishes with Rising Trend (over 5%)</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900">{risingCount} / {rows.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <p className="text-xs font-medium text-slate-500">Selected Parish</p>
          <p className="mt-1 text-lg font-semibold text-brand-700">{selected.name}</p>
          <p className="text-xs text-slate-500">{selected.rha} RHA · {selected.scaledCases} cases</p>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-12">
        <div className="xl:col-span-7 rounded-2xl border border-slate-200 bg-slate-50 p-4 flex flex-col justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">
              14 Parishes Overview (JM01–JM14)
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {rows.map((p) => {
                const isSelected = p.id === selected.id;
                const badgeClass =
                  p.level === 'High'
                    ? 'bg-red-100 text-red-800 border-red-200'
                    : p.level === 'Moderate'
                    ? 'bg-amber-100 text-amber-800 border-amber-200'
                    : 'bg-blue-100 text-blue-800 border-blue-200';

                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedId(p.id)}
                    className={`flex items-center justify-between rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? 'border-brand-700 bg-white shadow-sm ring-1 ring-brand-700'
                        : 'border-slate-200 bg-white/80 hover:bg-white'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-1.5">
                        <MapPin size={13} className="text-brand-600 shrink-0" />
                        <span className="text-xs font-semibold text-slate-900">{p.name}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {p.code} · {p.rha}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-semibold text-slate-900">{p.scaledCases}</p>
                      <span className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badgeClass}`}>
                        {p.level}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-red-600" /> High (60+)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-600" /> Moderate (30–59)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-blue-600" /> Low (under 30)
              </span>
            </div>
            <span className="text-slate-500">Select any parish to view trend</span>
          </div>
        </div>

        <div className="xl:col-span-5 flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4">
          <div className="border-b border-slate-100 pb-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{selected.rha} RHA · {selected.code}</p>
                <h3 className="text-lg font-semibold text-slate-900">{selected.name}</h3>
              </div>
              <TrendBadge delta={selected.delta} />
            </div>
            <div className="mt-3 flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5">
              <div>
                <p className="text-xs text-slate-500">5-Period Trend</p>
                <p className="text-sm font-semibold text-slate-800">{selected.scaledCases} cases</p>
              </div>
              <Sparkline values={selected.series} />
            </div>
          </div>

          <div className="mt-3 max-h-64 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-white text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-2 pr-2 font-semibold">Parish</th>
                  <th className="py-2 px-2 font-semibold text-right">Cases</th>
                  <th className="py-2 pl-2 font-semibold text-right">Trend</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => setSelectedId(r.id)}
                    className={`cursor-pointer transition hover:bg-slate-50 ${r.id === selected.id ? 'bg-brand-50/70 font-semibold' : ''}`}
                  >
                    <td className="py-2 pr-2 text-slate-800">{r.name}</td>
                    <td className="py-2 px-2 text-right text-slate-700">{r.scaledCases}</td>
                    <td className="py-2 pl-2 text-right"><TrendBadge delta={r.delta} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}