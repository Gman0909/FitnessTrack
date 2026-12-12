import { useState, useEffect, useRef } from 'react';
import { useUnit } from '../../units.js';
import { computeProgressionHint } from '../../progressionHint.js';
import { mcColor, loggedPerf, PERF_GLYPH, PERF_COLOR } from './helpers.js';
import { SetRow, setGridClass } from './SetRow.jsx';
import { ExerciseHistoryModal } from './ExerciseHistory.jsx';

// ── Exercise card ──────────────────────────────────────────────────────────────
//
// Collapsed (finished / upcoming): one line — status, name, a summary of the
// sets, muscle group. Tap to expand. Expanded: the set rows, the overload hint,
// "Add set", and a ⋯ menu for history / edit / remove set / resume weight.

function StatusDot({ done, partial }) {
  if (done) return (
    <span style={{ width: '28px', height: '28px', borderRadius: '50%', background: 'var(--success)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--bg)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
    </span>
  );
  return <span style={{ width: '28px', height: '28px', borderRadius: '50%', boxSizing: 'border-box', border: `2px solid ${partial ? 'var(--accent)' : 'var(--border-strong)'}`, flexShrink: 0 }} />;
}

function MuscleLabel({ muscleGroup, equipment }) {
  const c = mcColor(muscleGroup);
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.7rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--muted)' }}>
      <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: c, flexShrink: 0 }} />
      <span>{muscleGroup}{equipment && <span style={{ color: 'var(--dim)' }}> · {equipment}</span>}</span>
    </span>
  );
}

export function ExerciseCard({ exercise, isOpen, onToggle, onFocusCard, onAddSet, onRemoveSet, onEdit, onResumeWeight, isDragOver, onDragStart, onDragOver, onDrop, onDragEnd, getStatus, onWeightChange, onRepsChange, onClickTick, onClickUndo, isBodyweight = false, bodyweightStr = '', onBodyweightChange, isReadOnly = false }) {
  const { unit, toKg } = useUnit();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return;
    const close = e => { if (!menuRef.current?.contains(e.target)) setMenuOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('touchstart', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('touchstart', close); };
  }, [menuOpen]);

  const isSetDone   = (setNum) => {
    const st = getStatus(exercise.exercise_id, setNum);
    return st.status === 'logged' || st.status === 'skipped';
  };
  const lastSetDone = isSetDone(exercise.sets.length);
  // "Complete" once every set is logged or skipped.
  const exerciseComplete = exercise.sets.every(s => isSetDone(s.set_num));
  const anyDone = exercise.sets.some(s => isSetDone(s.set_num));

  // Reps-only exercises (bodyweight / weight-paused) can only grow by adding
  // sets, up to the user's configured optimal_sets ceiling (default 6). When
  // all sets are logged at the rep ceiling and the optimal target is reached,
  // there is no further automatic progression path — a stall alert fires.
  const repsOnly    = isBodyweight || exercise.pause_weight === 1;
  const optimalSets = exercise.optimal_sets ?? 6;
  const isStalled   = repsOnly && exercise.sets.length >= optimalSets && exerciseComplete &&
    exercise.sets.every(s => {
      const st = getStatus(exercise.exercise_id, s.set_num);
      return st.status === 'logged' && parseInt(st.reps, 10) >= exercise.rep_max;
    });

  // Progressive-overload hint: this session's target vs the user's last logged
  // performance of this exercise. Shown only while the card is in progress.
  const volumeHint = computeProgressionHint({
    sets: exercise.sets,
    repMin: exercise.rep_min,
    repMax: exercise.rep_max,
    exerciseComplete,
    isBodyweight,
    unit,
  });

  // ── Collapsed summary ──────────────────────────────────────────────────────
  // Logged sets: their values with the ▲/=/▼ verdict. Nothing logged yet: the
  // prescription (sets × target reps, and the working weight).
  const summary = (() => {
    if (anyDone) {
      const rows = exercise.sets.map(s => {
        const st = getStatus(exercise.exercise_id, s.set_num);
        if (st.status === 'skipped') return { skipped: true, key: s.set_num };
        if (st.status !== 'logged') return null;
        const perf = loggedPerf({ set: s, weight: st.weight, reps: st.reps, isBodyweight, repMin: exercise.rep_min, repMax: exercise.rep_max, toKg });
        return { key: s.set_num, weight: st.weight, reps: st.reps, perf };
      }).filter(Boolean);
      const weights = new Set(rows.filter(r => !r.skipped).map(r => r.weight));
      const shared  = !isBodyweight && weights.size === 1 ? [...weights][0] : null;
      return (
        <>
          {shared && <>{shared} {unit} · </>}
          {rows.map((r, i) => (
            <span key={r.key}>
              {i > 0 && ' '}
              {r.skipped ? '–' : <>{!isBodyweight && !shared ? `${r.weight}×` : ''}{r.reps}{r.perf && <span style={{ color: PERF_COLOR[r.perf], fontSize: r.perf === 'met' ? '1.05em' : '0.85em', fontWeight: 700, marginLeft: '1px' }}>{PERF_GLYPH[r.perf]}</span>}</>}
            </span>
          ))}
        </>
      );
    }
    const first = exercise.sets[0];
    const n = exercise.sets.length;
    const reps = Math.max(exercise.rep_min, Math.min(exercise.rep_max, first?.reps ?? exercise.rep_min));
    const w = first?.weight > 0 ? (unit === 'lbs' ? Math.round(first.weight * 2.2046 * 10) / 10 : first.weight) : null;
    if (isBodyweight) return `Bodyweight · ${n} × ${reps}`;
    return `${n} × ${reps}${w != null ? ` · ${w} ${unit}` : first?.prev_reps == null ? ' · first session' : ''}`;
  })();

  const dragProps = {
    draggable: true,
    onDragStart: e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); onDragStart(); },
    onDragOver: e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; onDragOver(); },
    onDrop: e => { e.preventDefault(); onDrop(); },
    onDragEnd,
  };
  // Focus inside the card (or a press — Safari doesn't focus tapped buttons)
  // makes it the card the side panel follows.
  const focusProps = { onFocus: onFocusCard, onPointerDown: onFocusCard };
  const cardStyle = {
    background: isDragOver ? 'var(--surface2)' : 'var(--surface)', borderRadius: '14px',
    border: `1px solid ${isDragOver ? 'var(--muted)' : isOpen ? 'var(--border-strong)' : 'var(--border)'}`,
    transition: 'border-color 0.1s, background 0.1s', marginBottom: '10px',
  };

  if (!isOpen) return (
    <section {...dragProps} {...focusProps} style={cardStyle}>
      <button type="button" onClick={onToggle} aria-expanded="false"
        style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 14px', minHeight: '60px', background: 'none', border: 'none', color: 'var(--text)', textAlign: 'left', cursor: 'pointer', font: 'inherit' }}>
        <StatusDot done={exerciseComplete} partial={anyDone && !exerciseComplete} />
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: '0.95rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{exercise.name}</span>
          <span style={{ display: 'block', fontSize: '0.78rem', color: 'var(--muted)', marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{summary}</span>
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--muted)', flexShrink: 0 }}>
          <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: mcColor(exercise.muscle_group) }} />
          {exercise.muscle_group}
        </span>
      </button>
    </section>
  );

  const menuItem = { display: 'flex', alignItems: 'center', width: '100%', minHeight: '44px', padding: '0 14px', background: 'none', border: 'none', color: 'var(--text)', fontSize: '0.9rem', textAlign: 'left', cursor: 'pointer' };
  const canRemove = !isReadOnly && exercise.sets.length > 1 && !lastSetDone;

  return (
    <section {...dragProps} {...focusProps} style={{ ...cardStyle, padding: '14px 14px 6px' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
        <button type="button" onClick={onToggle} aria-expanded="true" aria-label={`Collapse ${exercise.name}`}
          style={{ flex: 1, minWidth: 0, background: 'none', border: 'none', padding: 0, textAlign: 'left', color: 'var(--text)', cursor: 'pointer', font: 'inherit' }}>
          <MuscleLabel muscleGroup={exercise.muscle_group} equipment={exercise.equipment} />
          <span style={{ display: 'block', margin: '4px 0 0', fontSize: '1.12rem', fontWeight: 700, lineHeight: 1.25 }}>
            {exercise.name}
            {exerciseComplete && <span style={{ color: 'var(--success)', marginLeft: '6px' }}>✓</span>}
          </span>
        </button>
        <div ref={menuRef} style={{ position: 'relative', flexShrink: 0 }}>
          <button type="button" onClick={() => setMenuOpen(o => !o)} aria-label={`${exercise.name} options`} aria-expanded={menuOpen}
            style={{ width: '44px', height: '44px', margin: '-8px -8px 0 0', background: 'none', border: 'none', color: 'var(--muted)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', borderRadius: '10px' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
          </button>
          {menuOpen && (
            <div role="menu" style={{ position: 'absolute', right: '-8px', top: '40px', zIndex: 20, minWidth: '200px', background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: '12px', overflow: 'hidden', boxShadow: '0 10px 24px rgba(0,0,0,0.45)' }}>
              <button type="button" role="menuitem" className="ft-row-btn" style={menuItem} onClick={() => { setMenuOpen(false); setHistoryOpen(true); }}>History</button>
              {onEdit && <button type="button" role="menuitem" className="ft-row-btn" style={menuItem} onClick={() => { setMenuOpen(false); onEdit(); }}>Edit exercise</button>}
              {canRemove && <button type="button" role="menuitem" className="ft-row-btn" style={menuItem} onClick={() => { setMenuOpen(false); onRemoveSet(); }}>Remove last set</button>}
              {exercise.pause_weight === 1 && <button type="button" role="menuitem" className="ft-row-btn" style={{ ...menuItem, color: 'var(--accent)' }} onClick={() => { setMenuOpen(false); onResumeWeight?.(); }}>Resume weight increases</button>}
            </div>
          )}
        </div>
      </div>

      {/* Overload hint / stall alert / paused-weight note */}
      {(isStalled || exercise.pause_weight === 1 || volumeHint?.text) ? (
      <div style={{ fontSize: '0.8rem', margin: '4px 0 0', color: isStalled ? 'var(--accent)' : volumeHint ? volumeHint.color : 'var(--muted)' }}>
        {isStalled
          ? <>Progression stalled at optimal set target.{' '}
              {onEdit && <button type="button" onClick={onEdit} style={{ background: 'none', border: 'none', color: 'var(--accent)', textDecoration: 'underline', cursor: 'pointer', fontSize: 'inherit', padding: '4px 2px', margin: '-4px -2px' }}>Edit settings</button>}
            </>
          : exercise.pause_weight === 1
            ? <button type="button" onClick={() => onResumeWeight?.()} style={{ background: 'none', border: 'none', color: 'var(--accent)', cursor: 'pointer', fontSize: 'inherit', padding: 0 }}>Weight paused — tap to resume</button>
            : volumeHint.text}
      </div>
      ) : null}
      <div style={{ height: '12px' }} />

      {isBodyweight && (() => {
        const bwLocked = exercise.sets.some(s => isSetDone(s.set_num));
        return (
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '10px', fontSize: '0.8rem', color: 'var(--muted)' }}>
            Bodyweight
            <input
              type="number" inputMode="decimal" autoComplete="off" value={bodyweightStr} min="0" step="0.5"
              onChange={e => onBodyweightChange?.(e.target.value)}
              placeholder={unit === 'lbs' ? '160' : '70'}
              disabled={bwLocked}
              style={{ width: '88px', height: '40px', padding: '0 0.5rem', border: '1px solid var(--border-strong)', borderRadius: '10px', background: 'var(--input-bg)', color: bwLocked ? 'var(--dim)' : 'var(--text)', textAlign: 'center', fontSize: '1rem', opacity: bwLocked ? 0.6 : 1 }}
            />
            <span style={{ color: 'var(--dim)' }}>{unit}{bwLocked ? ' · locked' : ''}</span>
          </label>
        );
      })()}

      <div className={setGridClass(isBodyweight)} style={{ fontSize: '0.64rem', fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--dim)', paddingBottom: '4px' }}>
        <span>Set</span><span>Last</span>
        {!isBodyweight && <span style={{ textAlign: 'center' }}>{unit}</span>}
        <span style={{ textAlign: 'center' }}>Reps</span><span />
      </div>

      {exercise.sets.map(set => {
        const st = getStatus(exercise.exercise_id, set.set_num);
        return (
          <SetRow key={set.set_num} set={set}
            isBodyweight={isBodyweight}
            bodyweightStr={bodyweightStr}
            isReadOnly={isReadOnly}
            status={st.status}
            weight={st.weight}
            reps={st.reps}
            repMin={exercise.rep_min}
            repMax={exercise.rep_max}
            onWeightChange={(val) => onWeightChange(exercise.exercise_id, set.set_num, val)}
            onRepsChange={(val) => onRepsChange(exercise.exercise_id, set.set_num, val)}
            onClickTick={() => onClickTick(exercise.exercise_id, set.set_num)}
            onClickUndo={() => onClickUndo(exercise.exercise_id, set.set_num)}
          />
        );
      })}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px', borderTop: '1px solid var(--border)' }}>
        {!isReadOnly
          ? <button type="button" onClick={onAddSet}
              style={{ display: 'flex', alignItems: 'center', gap: '6px', height: '44px', padding: 0, background: 'none', border: 'none', color: 'var(--text)', fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer' }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
              Add set
            </button>
          : <span />}
        <button type="button" onClick={() => setHistoryOpen(true)}
          style={{ height: '44px', padding: 0, background: 'none', border: 'none', color: 'var(--muted)', fontSize: '0.85rem', cursor: 'pointer' }}>
          History
        </button>
      </div>

      {historyOpen && (
        <ExerciseHistoryModal exercise={exercise} onClose={() => setHistoryOpen(false)} />
      )}
    </section>
  );
}
