import { useState, useEffect } from 'react';
import { api } from '../../api/index.js';
import { useUnit } from '../../units.js';
import { fmtShort } from './helpers.js';

// ── Session side panel (wide screens) ─────────────────────────────────────────
// Session totals, the open exercise's volume trend and last time's numbers.
// Rendered always; CSS (.ft-today-side) shows it on wide screens.

// Same condition as the "wide" layout in index.html.
const WIDE = '(min-width: 900px), (min-width: 840px) and (min-height: 500px)';

function useIsWide() {
  const [wide, setWide] = useState(() => window.matchMedia?.(WIDE).matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia?.(WIDE);
    if (!mq) return;
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

// Small volume trend, drawn at its real size (288×128) so labels stay legible.
// One series: no legend; first/last dates and the latest value labelled; each
// point carries a native tooltip.
function MiniTrend({ rows, toDisp }) {
  const W = 288, H = 128, L = 34, R = 12, T = 18, B = 22;
  const vals = rows.map(r => Math.round(toDisp(r.volume)));
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = (hi - lo) * 0.15 || Math.max(1, hi * 0.1);
  const yLo = lo - pad, yHi = hi + pad;
  const x = i => L + (rows.length > 1 ? i * (W - L - R) / (rows.length - 1) : (W - L - R) / 2);
  const y = v => T + (H - T - B) * (1 - (v - yLo) / (yHi - yLo));
  const pts = vals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const last = vals.length - 1;
  const txt = { fill: 'var(--dim)', fontSize: 10, fontFamily: 'inherit' };
  return (
    <svg width="100%" viewBox={`0 0 ${W} ${H}`} role="img"
      aria-label={`Volume per session, from ${vals[0]} to ${vals[last]} over ${vals.length} sessions`}>
      {[hi, lo].map((v, i) => (
        <g key={i}>
          <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--border)" strokeWidth="1" />
          <text x={L - 6} y={y(v) + 3} textAnchor="end" style={txt}>{v.toLocaleString()}</text>
        </g>
      ))}
      <polyline points={pts} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" />
      {vals.map((v, i) => (
        <circle key={i} cx={x(i)} cy={y(v)} r={i === last ? 5 : 4} fill="var(--accent)" stroke="var(--surface)" strokeWidth="2">
          <title>{`${fmtShort(rows[i].date)}: ${v.toLocaleString()}`}</title>
        </circle>
      ))}
      <text x={x(0)} y={H - 6} textAnchor="start" style={txt}>{fmtShort(rows[0].date)}</text>
      <text x={x(last)} y={H - 6} textAnchor="end" style={txt}>{fmtShort(rows[last].date)}</text>
    </svg>
  );
}

const card  = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '14px', padding: '16px' };
const kicker = { fontSize: '0.7rem', fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--muted)' };

export function SessionSidePanel({ exercises, getStatus, openExercise, doneSets, totalSets, allDone, sessionDate }) {
  const { unit } = useUnit();
  const wide = useIsWide();
  const [history, setHistory] = useState(null);
  const openId = openExercise?.exercise_id;

  // Only fetch the trend when the panel is actually on screen.
  useEffect(() => {
    if (!wide || !openId) { setHistory(null); return; }
    let live = true;
    api.getExerciseHistory(openId).then(h => { if (live) setHistory(h); }).catch(() => { if (live) setHistory([]); });
    return () => { live = false; };
  }, [wide, openId]);

  // Today's point only once the exercise is finished — a half-logged session
  // would read as a sudden drop.
  const openDone = openExercise?.sets.every(s => ['logged', 'skipped'].includes(getStatus(openId, s.set_num).status));
  const trend = (history ?? []).filter(r => openDone || r.date !== sessionDate);

  const toDisp = kg => unit === 'lbs' ? Math.round(kg * 2.2046 * 10) / 10 : kg;

  // Volume logged so far, in the display unit (weights are held in it).
  let volume = 0;
  for (const ex of exercises) {
    if (ex.equipment === 'bodyweight') continue;
    for (const s of ex.sets) {
      const st = getStatus(ex.exercise_id, s.set_num);
      if (st.status === 'logged') volume += (parseFloat(st.weight) || 0) * (parseInt(st.reps, 10) || 0);
    }
  }

  const lastTime = exercises.map(ex => {
    const prev = ex.sets.filter(s => s.prev_reps != null);
    if (!prev.length) return { id: ex.exercise_id, name: ex.name, text: '—' };
    if (ex.equipment === 'bodyweight') return { id: ex.exercise_id, name: ex.name, text: prev.map(s => s.prev_reps).join(', ') };
    const ws = new Set(prev.map(s => s.prev_weight));
    const text = ws.size === 1
      ? `${toDisp(prev[0].prev_weight)} × ${prev.map(s => s.prev_reps).join(', ')}`
      : prev.map(s => `${toDisp(s.prev_weight)}×${s.prev_reps}`).join(', ');
    return { id: ex.exercise_id, name: ex.name, text };
  });

  return (
    <aside className="ft-today-side" aria-label="Session summary">
      <section style={card}>
        <div style={kicker}>This session</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px', marginTop: '10px' }}>
          <div>
            <div style={{ fontSize: '1.6rem', fontWeight: 800 }}>{doneSets}<span style={{ fontSize: '0.95rem', color: 'var(--muted)', fontWeight: 600 }}> / {totalSets}</span></div>
            <div style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>sets done</div>
          </div>
          <div>
            <div style={{ fontSize: '1.6rem', fontWeight: 800 }}>{Math.round(volume).toLocaleString()}<span style={{ fontSize: '0.95rem', color: 'var(--muted)', fontWeight: 600 }}> {unit}</span></div>
            <div style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>{allDone ? 'volume' : 'volume so far'}</div>
          </div>
        </div>
        <div style={{ height: '6px', borderRadius: '3px', background: 'var(--surface3)', marginTop: '14px', overflow: 'hidden' }}>
          <div style={{ width: `${totalSets ? (doneSets / totalSets) * 100 : 0}%`, height: '100%', background: allDone ? 'var(--success)' : 'var(--accent)', borderRadius: '3px' }} />
        </div>
      </section>

      {openExercise && (
        <section style={card}>
          <div style={{ fontSize: '0.9rem', fontWeight: 600 }}>{openExercise.name}</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--muted)', marginTop: '2px' }}>Volume per session ({unit}·reps)</div>
          <div style={{ marginTop: '10px' }}>
            {history == null
              ? <div style={{ fontSize: '0.8rem', color: 'var(--dim)' }}>Loading…</div>
              : trend.length < 2
                ? <div style={{ fontSize: '0.8rem', color: 'var(--dim)' }}>The trend appears after two sessions.</div>
                : <MiniTrend rows={trend.slice(-8)} toDisp={toDisp} />}
          </div>
        </section>
      )}

      <section style={card}>
        <div style={kicker}>Last time</div>
        {lastTime.map(r => (
          <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', fontSize: '0.85rem', marginTop: '8px' }}>
            <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name}</span>
            <span style={{ color: 'var(--muted)', whiteSpace: 'nowrap' }}>{r.text}</span>
          </div>
        ))}
      </section>
    </aside>
  );
}
