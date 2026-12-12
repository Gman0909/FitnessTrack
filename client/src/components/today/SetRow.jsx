import { useState } from 'react';
import { useUnit } from '../../units.js';
import { weightAdjustedTarget } from '../../../../shared/algorithm.js';
import { loggedPerf, PERF_GLYPH, PERF_COLOR } from './helpers.js';

// ── Set row ────────────────────────────────────────────────────────────────────
//
// One compact row per set: set number · last time · weight · reps · tick.
// Logged rows are tinted and read as plain values; the tick un-logs them.

// Column template (CSS .ft-setgrid in index.html), shared with the card's
// header row — phones and desktop size the columns differently.
export function setGridClass(isBodyweight) {
  return isBodyweight ? 'ft-setgrid bw' : 'ft-setgrid';
}

function CheckIcon({ color }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12l5 5 9-10" />
    </svg>
  );
}

// Controlled component — status / weight / reps are owned by the parent
// (TodayPage's setStatuses Map). All actions go through callbacks; no local
// state, no refs, no liveValues. This eliminates stale-state-after-reload bugs.
export function SetRow({
  set, isBodyweight, bodyweightStr, isReadOnly,
  status, weight, reps, repMin, repMax,
  onWeightChange, onRepsChange, onClickTick, onClickUndo,
}) {
  const { unit, toKg } = useUnit();
  // Weight last committed (on blur) for the deviation re-targeting below.
  const [evalWeight, setEvalWeight] = useState(weight);

  const toDisp = kg => unit === 'lbs' ? Math.round(kg * 2.2046 * 10) / 10 : kg;
  const last = set.prev_reps == null ? '—'
    : (isBodyweight || !(set.prev_weight > 0)) ? `${set.prev_reps}`
    : `${toDisp(set.prev_weight)} × ${set.prev_reps}`;

  const rowBase = { minHeight: '52px', margin: '0 -8px', padding: '0 8px', borderRadius: '10px' };
  const gridClass = setGridClass(isBodyweight);
  const setNum  = <span style={{ fontWeight: 600, fontSize: '0.95rem', color: 'var(--muted)' }}>{set.set_num}</span>;
  const lastCol = <span style={{ fontSize: '0.82rem', color: 'var(--dim)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{last}</span>;

  if (status === 'skipped') return (
    <div className={gridClass} style={rowBase}>
      {setNum}{lastCol}
      <span style={{ gridColumn: isBodyweight ? 'span 1' : 'span 2', fontSize: '0.85rem', color: 'var(--dim)', textAlign: 'center' }}>Skipped</span>
      {!isReadOnly
        ? <button type="button" onClick={onClickUndo} style={{ height: '44px', background: 'none', border: 'none', color: 'var(--muted)', fontSize: '0.8rem', cursor: 'pointer', textDecoration: 'underline', padding: 0 }}>Undo</button>
        : <span />}
    </div>
  );

  const weightFilled = isBodyweight ? bodyweightStr !== '' : weight !== '';
  const isLogged = status === 'logged';

  const handleFocusSelect = e => e.target.select();

  // P7: guard against typo-driven progression. A logged weight far off the
  // target (>25%), or an implausibly high rep count, prompts a confirm before
  // logging — only on the log action, not when un-ticking an already-logged set.
  const logWithGuard = () => {
    if (!isLogged) {
      const issues = [];
      if (!isBodyweight && set.weight > 0) {
        const w = toKg(parseFloat(weight));
        if (Number.isFinite(w) && w > 0 && Math.abs(w - set.weight) / set.weight >= 0.25)
          issues.push(`weight (${weight} ${unit})`);
      }
      const r = parseInt(reps, 10);
      if (Number.isFinite(r) && r > Math.max(repMax * 2, 30)) issues.push(`${r} reps`);
      if (issues.length && !window.confirm(`That ${issues.join(' and ')} looks unusual — possible typo. Log it anyway?`))
        return;
    }
    onClickTick();
  };

  const handleKeyDown = e => {
    if (e.key !== 'Enter' || isReadOnly || isLogged) return;
    const repsDone = parseInt(reps, 10);
    if (!repsDone || repsDone < 1) return;
    const weightPresent = isBodyweight ? bodyweightStr !== '' : weight !== '';
    if (!weightPresent) return;
    e.preventDefault();
    e.target.blur();
    logWithGuard();
  };

  // Disable inputs once a set is logged — to edit, un-tick (✓) first.
  const inputsLocked = isReadOnly || isLogged;

  // Weight-deviation rep target. When the loaded weight differs from the
  // recommendation, the rep target re-derives to preserve volume (±15% band);
  // beyond the band there is no comparable target, shown as "?". Re-evaluated
  // when the weight cell loses focus, or from the logged weight once set is in.
  const effWeight  = isLogged ? weight : evalWeight;
  const adj = (!isBodyweight && set.weight != null && effWeight !== '' && effWeight != null)
    ? weightAdjustedTarget({ weight: set.weight, reps: set.reps }, toKg(parseFloat(effWeight)), { repMin, repMax })
    : null;
  const outOfBand  = adj != null && !adj.inBand;
  const targetReps = (adj && adj.inBand) ? adj.reps : Math.max(repMin, Math.min(repMax, set.reps ?? repMin));

  // The tick activates only when both weight and reps hold a usable value —
  // typed, or available as a recommendation. Weight's recommendation is the
  // pre-filled target (weightFilled covers it); reps has a recommendation
  // whenever the weight is in-band (out-of-band shows "?" and needs a typed
  // value). Clicking with reps blank logs the recommendation (see handleLog).
  const repsEntered = reps !== '' && parseInt(reps, 10) >= 1;
  const canLog = !isReadOnly && (isLogged || (weightFilled && (repsEntered || !outOfBand)));

  // Actual-vs-target glyph — the shared rule (helpers.loggedPerf): hitting the
  // shown target is =, beating it ▲, falling short ▼; suppressed on first-time
  // sets and out-of-band weights. The algorithm climbs on = or ▲ and holds on ▼.
  const perf = isLogged
    ? loggedPerf({ set, weight, reps, isBodyweight, repMin, repMax, toKg })
    : null;

  const inputStyle = {
    width: '100%', height: '44px', boxSizing: 'border-box', textAlign: 'center', padding: 0,
    fontSize: '1rem', fontWeight: isLogged ? 700 : 600, color: 'var(--text)', borderRadius: '10px',
    background: isLogged ? 'transparent' : 'var(--input-bg)',
    border: isLogged ? '1px solid transparent' : '1px solid var(--border-strong)',
    opacity: isReadOnly && !isLogged ? 0.6 : 1,
    cursor: isLogged ? 'default' : undefined,
  };

  return (
    <div className={gridClass} style={{ ...rowBase, background: isLogged ? 'var(--checked-bg)' : 'transparent', marginBottom: '4px' }}>
      {setNum}{lastCol}
      {!isBodyweight && (
        <input type="number" inputMode="decimal" autoComplete="off" className="ft-set-input" value={weight} onChange={e => onWeightChange(e.target.value)}
          onFocus={handleFocusSelect} onKeyDown={handleKeyDown}
          onBlur={() => setEvalWeight(weight)}
          aria-label={`Set ${set.set_num} weight (${unit})`}
          placeholder={unit} step={unit === 'lbs' ? '1' : '0.5'}
          disabled={inputsLocked}
          style={inputStyle}
        />
      )}
      <div style={{ position: 'relative' }}>
        <input type="number" inputMode="numeric" autoComplete="off" className="ft-set-input" value={reps} onChange={e => onRepsChange(e.target.value)}
          onFocus={handleFocusSelect} onKeyDown={handleKeyDown}
          aria-label={`Set ${set.set_num} reps`}
          placeholder={outOfBand ? '?' : (targetReps != null ? String(targetReps) : 'reps')} min="1" max="999"
          disabled={inputsLocked}
          style={inputStyle}
        />
        {perf && (
          <span title={`Target ${targetReps}`}
            style={{ position: 'absolute', right: '6px', top: '50%', transform: 'translateY(-50%)',
              fontSize: perf === 'met' ? '0.95rem' : '0.72rem', fontWeight: 700, color: PERF_COLOR[perf], pointerEvents: 'none' }}>
            {PERF_GLYPH[perf]}
          </span>
        )}
      </div>
      <button type="button" onClick={canLog ? logWithGuard : undefined} disabled={!canLog}
        aria-label={isLogged ? `Set ${set.set_num} logged — tap to undo` : `Log set ${set.set_num}`}
        style={{ width: '44px', height: '44px', padding: 0, border: 'none', background: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center',
          cursor: canLog ? 'pointer' : 'default', opacity: isReadOnly && !isLogged ? 0.4 : 1 }}>
        <span style={{ width: '36px', height: '36px', borderRadius: '50%', boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'background 0.15s, border-color 0.15s',
          background: isLogged ? 'var(--success)' : 'transparent',
          border: isLogged ? 'none' : `2px solid ${canLog ? 'var(--muted)' : 'var(--border-strong)'}` }}>
          {isLogged && <CheckIcon color="var(--bg)" />}
        </span>
      </button>
    </div>
  );
}
