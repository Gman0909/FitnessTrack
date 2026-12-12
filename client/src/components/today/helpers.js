import { weightAdjustedTarget, setPerformance, WEIGHT_EPS } from '../../../../shared/algorithm.js';

export const MONTH_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

export function fmtShort(dateStr) {
  const [, m, d] = dateStr.split('-').map(Number);
  return `${MONTH_SHORT[m - 1]} ${d}`;
}

export const DAY_LABELS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export const DAY_SHORT  = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// Colour-blind-safe categorical set — mirrors the --mc-* variables in index.html.
export const MC_COLORS = {
  chest: '#338ced', back: '#e76624', legs: '#00a888', shoulders: '#d28e05',
  biceps: '#e24d8b', core: '#0aac23', triceps: '#9887ef',
};

export function mcColor(mg) { return MC_COLORS[mg] ?? '#8a8f97'; }

// Actual-vs-target verdict for a LOGGED set, judged against the rep target
// shown on the card (the weight-adjusted one when the weight deviates):
// 'up' | 'met' | 'down', or null when there's nothing comparable (first-time
// set, out-of-band weight). Shared by SetRow's glyph and the collapsed card
// summary so both always agree.
export function loggedPerf({ set, weight, reps, isBodyweight, repMin, repMax, toKg }) {
  const loggedReps = parseInt(reps, 10);
  if (!Number.isFinite(loggedReps) || set.prev_reps == null) return null;
  const wKg = toKg(parseFloat(weight));
  const adj = (!isBodyweight && set.weight != null && weight !== '' && weight != null)
    ? weightAdjustedTarget({ weight: set.weight, reps: set.reps }, wKg, { repMin, repMax })
    : null;
  if (adj && !adj.inBand) return null;
  const targetReps = adj ? adj.reps : Math.max(repMin, Math.min(repMax, set.reps ?? repMin));
  let perf = setPerformance(targetReps, loggedReps);
  // A heavier weight for the target's own reps is always a gain. The adjusted
  // target normally drops below those reps, but can't go under repMin — so at
  // the rep floor it would otherwise read =.
  if (perf === 'met' && adj && set.weight > 0 && loggedReps >= set.reps && wKg > set.weight + WEIGHT_EPS)
    perf = 'up';
  return perf;
}

export const PERF_GLYPH = { up: '▲', met: '=', down: '▼' };
export const PERF_COLOR = { up: 'var(--success)', met: 'var(--met)', down: 'var(--danger)' };

export function fmtDate(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0))
    .toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
}
