import { useState, useEffect, useCallback } from 'react';
import { api } from '../api/index.js';
import { useUnit } from '../units.js';
import { Link } from 'react-router-dom';
import {
  BarChart, Bar,
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';
import { mcColor } from '../components/today/helpers.js';

const TT = {
  contentStyle: { background: '#1f2125', border: '1px solid #2a2d32', borderRadius: '10px', color: '#ededed', fontSize: '0.82rem' },
  cursor: { fill: 'rgba(255,255,255,0.04)' },
};
const AXIS = { fill: '#8a8f97', fontSize: 10 };
const GRID = '#24262b';

function fmtWeek(str) {
  const d = new Date(str + 'T00:00:00Z');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

// Weekly chart bars are anchored on the Monday of each week. Showing only that
// Monday's date on the axis was misread as "the workout was on April 27" when
// the workout was really on Friday May 1 (same week). The range form makes the
// week-aggregation explicit.
function fmtWeekRange(str) {
  const start = new Date(str + 'T00:00:00Z');
  const end   = new Date(start);
  end.setUTCDate(start.getUTCDate() + 6);
  const fmt = d => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return `${fmt(start)}–${fmt(end)}`;
}

// A titled card; `wide` spans both columns of the desktop grid.
function Card({ title, note, wide, children }) {
  return (
    <section className="ft-card" style={{ padding: '14px', minWidth: 0, gridColumn: wide ? '1 / -1' : undefined }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.75rem', marginBottom: '10px' }}>
        <h2 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700, color: 'var(--text)' }}>{title}</h2>
        {note && <span style={{ fontSize: '0.75rem', color: 'var(--muted)', textAlign: 'right' }}>{note}</span>}
      </div>
      {children}
    </section>
  );
}

function StatCard({ label, value, sub }) {
  return (
    <div className="ft-card" style={{ padding: '10px 12px' }}>
      <div style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>{label}</div>
      <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text)', lineHeight: 1.2, marginTop: '2px' }}>
        {value}{sub && <span style={{ fontSize: '0.8rem', color: 'var(--muted)', fontWeight: 600 }}> {sub}</span>}
      </div>
    </div>
  );
}

const listRow = { display: 'flex', alignItems: 'center', gap: '0.6rem', minHeight: '40px', borderTop: '1px solid var(--border)' };
const dot = mg => <span style={{ width: 8, height: 8, borderRadius: '50%', background: mcColor(mg), flexShrink: 0 }} />;

// ── Main page ─────────────────────────────────────────────────────────────────

export function StatsPage() {
  const [scope,     setScope]     = useState('all');
  const [stats,     setStats]     = useState(null);
  const [loading,   setLoading]   = useState(true);
  const [exercises, setExercises] = useState([]);
  const [selEx,     setSelEx]     = useState(null);
  const [exHistory, setExHistory] = useState([]);
  const [exMetric,  setExMetric]  = useState('volume');
  const { unit, display } = useUnit();

  const load = useCallback(() => {
    setLoading(true);
    api.getStats(scope).then(s => { setStats(s); setLoading(false); });
  }, [scope]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { api.getLoggedExercises().then(setExercises); }, []);
  useEffect(() => {
    if (!selEx) return;
    api.getExerciseHistory(selEx.exercise_id).then(setExHistory);
  }, [selEx]);

  const { overview, weekly_volume = [], session_volume = [], muscle_volume = [], muscle_progress = [], personal_bests = [], bodyweight_bests = [], top_exercises = [] } = stats ?? {};

  const volScale = unit === 'lbs' ? 2.2046 : 1;
  const volUnit  = unit === 'lbs' ? 'lbs' : 'kg';

  const volData  = weekly_volume.map(r => ({ week: fmtWeekRange(r.week_start), vol: Math.round(r.volume * volScale) }));
  const sessData = session_volume.map(r => ({ date: fmtWeek(r.date), vol: Math.round(r.volume * volScale) }));
  const mgData   = muscle_volume.map(r => ({ name: r.muscle_group, value: Math.round(r.volume * volScale) }));
  const mgTotal  = mgData.reduce((s, r) => s + r.value, 0);
  const mgMax    = mgData.reduce((m, r) => Math.max(m, r.value), 1);
  const maxSess  = top_exercises.reduce((m, e) => Math.max(m, e.session_count), 1);

  const exValue = r => exMetric === 'max_weight' ? r.max_weight : exMetric === 'e1rm' ? r.e1rm : r.volume;
  const exData = exHistory.map(r => ({
    date: r.date.slice(5),
    y: unit === 'lbs' ? +(exValue(r) * 2.2046).toFixed(1) : exValue(r),
  }));

  const noData = !loading && (overview?.total_workouts ?? 0) === 0;

  const seg = on => ({ height: '34px', padding: '0 12px', border: 'none', borderRadius: '9px', fontSize: '0.82rem', fontWeight: on ? 600 : 500, cursor: 'pointer', background: on ? 'var(--surface3)' : 'transparent', color: on ? 'var(--text)' : 'var(--muted)' });

  return (
    <div>
      {/* Header + scope toggle */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px', gap: '0.75rem', flexWrap: 'wrap' }}>
        <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 800, letterSpacing: '-0.02em', color: 'var(--text)' }}>Stats</h1>
        <div role="group" aria-label="Scope" style={{ display: 'flex', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '12px', padding: '3px' }}>
          {[['all', 'All time'], ['active', 'This plan']].map(([s, l]) => (
            <button key={s} type="button" onClick={() => setScope(s)} aria-pressed={scope === s} style={seg(scope === s)}>{l}</button>
          ))}
        </div>
      </div>

      {loading && !stats && <p style={{ color: 'var(--muted)' }}>Loading…</p>}

      {/* Overview tiles */}
      {stats && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px', marginBottom: '12px' }}>
          <StatCard label="Workouts" value={overview.total_workouts} />
          <StatCard label="Avg per week" value={overview.avg_per_week} />
          <StatCard label="Sets logged" value={overview.sets_logged.toLocaleString()} />
          <StatCard label="Total volume" value={Math.round(overview.total_volume * volScale).toLocaleString()} sub={`${volUnit}·reps`} />
        </div>
      )}

      {noData && (
        <div className="ft-card" style={{ textAlign: 'center', padding: '2.5rem 1rem', color: 'var(--muted)' }}>
          <p style={{ margin: '0 0 0.4rem' }}>No workout data{scope === 'active' ? ' for the active plan' : ''} yet.</p>
          <p style={{ margin: 0, fontSize: '0.85rem' }}>Log a workout to see your stats.</p>
        </div>
      )}

      <div className="ft-stats-grid">
        {/* Weekly volume — one bar per week */}
        {volData.length > 0 && (
          <Card title="Weekly volume" note={`${volUnit}·reps`}>
            <div style={{ width: '100%', height: 190 }}>
              <ResponsiveContainer>
                <BarChart data={volData} margin={{ top: 4, right: 4, left: -8, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={GRID} />
                  <XAxis dataKey="week" tick={AXIS} tickLine={false} axisLine={{ stroke: '#3a3d44' }} interval="preserveStartEnd" />
                  <YAxis tick={AXIS} tickLine={false} axisLine={false} width={44}
                    tickFormatter={v => v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v} />
                  <Tooltip {...TT} formatter={v => [`${v.toLocaleString()} ${volUnit}·reps`, 'Volume']} />
                  <Bar dataKey="vol" fill="#f0a030" radius={[4, 4, 0, 0]} maxBarSize={32} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
        )}

        {/* Per-session volume */}
        {sessData.length > 0 && (
          <Card title="Volume per workout" note={`${volUnit}·reps`}>
            <div style={{ width: '100%', height: 190 }}>
              <ResponsiveContainer>
                <LineChart data={sessData} margin={{ top: 4, right: 4, left: -8, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={GRID} />
                  <XAxis dataKey="date" tick={AXIS} tickLine={false} axisLine={{ stroke: '#3a3d44' }} interval="preserveStartEnd" />
                  <YAxis tick={AXIS} tickLine={false} axisLine={false} width={44}
                    tickFormatter={v => v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v} />
                  <Tooltip {...TT} formatter={v => [`${v.toLocaleString()} ${volUnit}·reps`, 'Volume']} />
                  <Line type="monotone" dataKey="vol" stroke="#338ced" strokeWidth={2}
                    dot={{ r: 4, fill: '#338ced', stroke: '#17181b', strokeWidth: 2 }} activeDot={{ r: 6 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Card>
        )}

        {/* Volume by muscle — labelled bars, largest first */}
        {mgData.length > 0 && (
          <Card title="Volume by muscle group">
            <div style={{ display: 'grid', gridTemplateColumns: '84px minmax(0, 1fr) 40px', gap: '10px 10px', alignItems: 'center', fontSize: '0.85rem' }}>
              {[...mgData].sort((a, b) => b.value - a.value).map(r => (
                <div key={r.name} style={{ display: 'contents' }} title={`${r.value.toLocaleString()} ${volUnit}·reps`}>
                  <span style={{ color: 'var(--text)', textTransform: 'capitalize' }}>{r.name}</span>
                  <div style={{ height: '8px', background: 'var(--surface3)', borderRadius: '4px' }}>
                    <div style={{ width: `${(r.value / mgMax) * 100}%`, height: '100%', background: mcColor(r.name), borderRadius: '4px' }} />
                  </div>
                  <span style={{ textAlign: 'right', color: 'var(--muted)', fontVariantNumeric: 'tabular-nums' }}>{Math.round(r.value / mgTotal * 100)}%</span>
                </div>
              ))}
            </div>
          </Card>
        )}

        {/* Progress by muscle group — first recorded week vs latest completed week */}
        {muscle_progress.length > 0 && (
          <Card title="Progress by muscle group">
            <p style={{ margin: '0 0 6px', fontSize: '0.75rem', color: 'var(--muted)' }}>
              {fmtWeekRange(muscle_progress[0].first_week)} → {fmtWeekRange(muscle_progress[0].last_week)} (latest completed week)
            </p>
            {muscle_progress.map(r => {
              const flat = r.trend === null || r.trend === 0;
              const up   = r.trend > 0;
              const color = flat ? 'var(--muted)' : up ? 'var(--success)' : 'var(--danger)';
              const last  = r.last_vol  != null ? Math.round(r.last_vol  * volScale).toLocaleString() : null;
              const first = r.first_vol != null ? Math.round(r.first_vol * volScale).toLocaleString() : null;
              return (
                <div key={r.muscle_group} style={{ ...listRow, padding: '6px 0' }}>
                  {dot(r.muscle_group)}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '0.86rem', color: 'var(--text)', textTransform: 'capitalize' }}>{r.muscle_group}</div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--dim)' }}>
                      {r.trend === null ? 'no comparable data in both weeks' : `${first} → ${last} ${volUnit}·reps`}
                    </div>
                  </div>
                  <span style={{ fontSize: '0.82rem', fontWeight: 600, color, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
                    {r.trend === null ? '—' : up ? `▲ +${r.trend}%` : flat ? '0%' : `▼ ${r.trend}%`}
                  </span>
                </div>
              );
            })}
          </Card>
        )}

        {/* Exercise progression */}
        {exercises.length > 0 && (
          <Card title="Exercise progression" wide>
            <select value={selEx?.exercise_id ?? ''} aria-label="Exercise"
              onChange={e => {
                const ex = exercises.find(x => x.exercise_id === Number(e.target.value)) ?? null;
                // Est. 1RM isn't offered for bodyweight lifts — fall back to volume.
                if (ex?.equipment === 'bodyweight') setExMetric(m => m === 'e1rm' ? 'volume' : m);
                setSelEx(ex);
              }}
              style={{ padding: '0 0.85rem', height: '46px', border: '1px solid var(--border)', borderRadius: '10px', fontSize: '16px', width: '100%', maxWidth: '420px', background: 'var(--input-bg)', color: 'var(--text)', marginBottom: '10px' }}>
              <option value="">Select an exercise…</option>
              {exercises.map(x => <option key={x.exercise_id} value={x.exercise_id}>{x.name}</option>)}
            </select>
            {selEx && <>
              <div role="group" aria-label="Metric" style={{ display: 'inline-flex', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: '12px', padding: '3px', marginBottom: '10px' }}>
                {[['volume', 'Volume'], ['max_weight', 'Max weight'], ...(selEx.equipment !== 'bodyweight' ? [['e1rm', 'Est. 1RM']] : [])].map(([k, l]) => (
                  <button key={k} type="button" onClick={() => setExMetric(k)} aria-pressed={exMetric === k} style={seg(exMetric === k)}>{l}</button>
                ))}
              </div>
              {exData.length > 0 ? (
                <div style={{ width: '100%', height: 210 }}>
                  <ResponsiveContainer>
                    <LineChart data={exData} margin={{ top: 4, right: 4, left: -8, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke={GRID} />
                      <XAxis dataKey="date" tick={AXIS} tickLine={false} axisLine={{ stroke: '#3a3d44' }} />
                      <YAxis tick={AXIS} tickLine={false} axisLine={false} width={48} />
                      <Tooltip {...TT}
                        formatter={v => exMetric === 'max_weight' || exMetric === 'e1rm'
                          ? [`${v} ${unit}`, exMetric === 'e1rm' ? 'Est. 1RM' : 'Max weight']
                          : [`${Math.round(v).toLocaleString()} ${volUnit}·reps`, 'Volume']} />
                      <Line type="monotone" dataKey="y" stroke="#f0a030" strokeWidth={2}
                        dot={{ r: 4, fill: '#f0a030', stroke: '#17181b', strokeWidth: 2 }} activeDot={{ r: 6 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : <p style={{ color: 'var(--muted)', fontSize: '0.875rem', margin: 0 }}>No data for this exercise yet.</p>}
            </>}
          </Card>
        )}

        {/* Personal bests — weighted exercises */}
        {personal_bests.length > 0 && (
          <Card title="Personal bests">
            {personal_bests.map(pb => (
              <div key={pb.exercise_id} style={listRow}>
                {dot(pb.muscle_group)}
                <span style={{ flex: 1, minWidth: 0, fontSize: '0.88rem', color: 'var(--text)' }}>{pb.name}</span>
                <span style={{ fontSize: '0.85rem', color: 'var(--muted)', fontVariantNumeric: 'tabular-nums' }}>{display(pb.max_weight)} × {pb.reps_done}</span>
              </div>
            ))}
          </Card>
        )}

        {/* Personal bests — bodyweight exercises, ranked by reps */}
        {bodyweight_bests.length > 0 && (
          <Card title="Bodyweight bests">
            {bodyweight_bests.map(pb => (
              <div key={pb.exercise_id} style={listRow}>
                {dot(pb.muscle_group)}
                <span style={{ flex: 1, minWidth: 0, fontSize: '0.88rem', color: 'var(--text)' }}>{pb.name}</span>
                <span style={{ fontSize: '0.85rem', color: 'var(--muted)', fontVariantNumeric: 'tabular-nums' }}>{pb.max_reps} reps</span>
              </div>
            ))}
          </Card>
        )}

        {/* Most trained */}
        {top_exercises.length > 0 && (
          <Card title="Most trained">
            {top_exercises.map(ex => (
              <div key={ex.exercise_id} style={{ borderTop: '1px solid var(--border)', padding: '8px 0' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '6px' }}>
                  {dot(ex.muscle_group)}
                  <span style={{ flex: 1, minWidth: 0, fontSize: '0.87rem', color: 'var(--text)' }}>{ex.name}</span>
                  <span style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>{ex.session_count} sessions</span>
                </div>
                <div style={{ height: 6, background: 'var(--surface3)', borderRadius: 3, overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${(ex.session_count / maxSess) * 100}%`, background: mcColor(ex.muscle_group), borderRadius: 3, transition: 'width 0.4s ease' }} />
                </div>
              </div>
            ))}
          </Card>
        )}
      </div>

      <p style={{ margin: '18px 0 0', fontSize: '0.82rem', color: 'var(--muted)' }}>
        Exports, backup and reset are under <Link to="/profile" style={{ color: 'var(--accent)' }}>Profile</Link>.
      </p>
    </div>
  );
}
