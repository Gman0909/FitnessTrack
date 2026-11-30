// Week-on-week per-lift verdict for the post-workout recap. Pure.
//
// Aggregates are { topW, vol, reps } — heaviest set weight, total volume
// (Σ weight × reps), and total reps — for this week's session and the prior
// comparable one (`prev` is null when there's no comparable history yet).
//
//   weight went up                     → 'up'    (heavier — progress even if reps reset)
//   weight went down                   → 'eased' (a deload; the algorithm easing off)
//   same weight, more volume           → 'up'    (more reps)
//   same weight, less volume           → 'down'  (an off day on this lift)
//   same weight, ~equal volume         → 'held'
//   no comparable prior session        → 'new'
//
// Bodyweight has no weight axis, so it compares reps only (up / down / held).
export function liftVerdict(thisAgg, prev, { isBodyweight = false } = {}) {
  if (!prev) return 'new';

  if (isBodyweight) {
    if (thisAgg.reps > prev.reps) return 'up';
    if (thisAgg.reps < prev.reps) return 'down';
    return 'held';
  }

  const dW = thisAgg.topW - prev.topW;
  if (dW >  0.05) return 'up';
  if (dW < -0.05) return 'eased';
  if (thisAgg.vol > prev.vol * 1.01) return 'up';
  if (thisAgg.vol < prev.vol * 0.99) return 'down';
  return 'held';
}

// A week-on-week 'up' can still mask a session where every set fell short of
// the target the algorithm prescribed — targets climbed faster than the lifter,
// yet this week still edged out last week's actuals. When that happens, cap the
// verdict at 'held' so the recap doesn't read as a clean win over a lift the
// workout card marked red (▼ vs target) on every set. Only 'up' is affected;
// 'eased'/'down'/'held'/'new' already reflect a non-winning or non-comparable
// state, so they pass through unchanged.
export function capVerdictToTargets(verdict, missedEveryTarget) {
  return verdict === 'up' && missedEveryTarget ? 'held' : verdict;
}

// The mirror of the ceiling: a week-on-week 'down' can penalise a lift where
// you met or beat the target on every set — e.g. lower sets got heavier and
// their reps reset, so total volume dipped even though every prescribed set was
// hit. When that happens, floor the verdict at 'held' so the recap doesn't mark
// a lift red (▼) that the workout card showed as all met/beat. Only 'down' is
// affected.
export function floorVerdictToTargets(verdict, metEveryTarget) {
  return verdict === 'down' && metEveryTarget ? 'held' : verdict;
}

// What the recap row shows for a lift, on the same axis that decided its
// verdict — so the numbers never contradict the arrow. Sets are
// [{ weight, reps }] in set order; `prevSets` is null when there's no history.
//
//   no prior / top weight changed  → { basis: 'top' }  (heaviest set → heaviest set)
//   same weight, every set at it   → { basis: 'sets', weight, prev: [reps], this: [{ reps, dir }] }
//     (bodyweight too, with weight null); dir = 'up'|'down'|'same' vs the same
//     set last time, null when that set didn't exist then
//   …but more than MAX_SETS_SHOWN  → { basis: 'reps', weight, prev, this }  (total reps)
//   same top weight, mixed weights → { basis: 'volume', prev, this }  (Σ weight × reps)
//
// The heaviest-set summary only reads correctly when the weight itself moved.
// At the same weight the verdict comes from volume, and the best set can drop
// while the total rises (12/9/5 → 10/10/8 shows as "41×12 → 41×10" next to ▲).
export const MAX_SETS_SHOWN = 4;
export function liftDisplay(thisSets, prevSets, { isBodyweight = false } = {}) {
  if (!prevSets || !prevSets.length) return { basis: 'top' };
  const w = s => s.weight ?? 0;
  const topOf = sets => Math.max(...sets.map(w));
  const top = topOf(thisSets);
  if (!isBodyweight && Math.abs(top - topOf(prevSets)) > 0.05) return { basis: 'top' };

  const uniform = isBodyweight || [...thisSets, ...prevSets].every(s => Math.abs(w(s) - top) <= 0.05);
  if (!uniform) {
    const vol = sets => Math.round(sets.reduce((a, s) => a + w(s) * s.reps, 0));
    return { basis: 'volume', prev: vol(prevSets), this: vol(thisSets) };
  }
  const weight = isBodyweight ? null : top;
  if (thisSets.length > MAX_SETS_SHOWN || prevSets.length > MAX_SETS_SHOWN) {
    const total = sets => sets.reduce((a, s) => a + s.reps, 0);
    return { basis: 'reps', weight, prev: total(prevSets), this: total(thisSets) };
  }
  return {
    basis: 'sets', weight,
    prev: prevSets.map(s => s.reps),
    this: thisSets.map((s, i) => {
      const p = prevSets[i];
      return { reps: s.reps, dir: !p ? null : s.reps > p.reps ? 'up' : s.reps < p.reps ? 'down' : 'same' };
    }),
  };
}

// Roll a list of verdicts into headline counts. `comparable` excludes 'new'
// lifts (nothing to compare), which is what "N of M up on last week" counts.
export function summarizeVerdicts(verdicts) {
  const c = { up: 0, held: 0, down: 0, eased: 0, new: 0 };
  for (const v of verdicts) c[v] = (c[v] ?? 0) + 1;
  const comparable = c.up + c.held + c.down + c.eased;
  return { ...c, comparable, total: comparable + c.new };
}
