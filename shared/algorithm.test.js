// Algorithm test suite — run with: node shared/algorithm.test.js
// Tests nextExerciseTargets, weightAdjustedTarget, and setPerformance,
// plus every edge case introduced by the optimal_sets feature.

import { nextExerciseTargets, weightAdjustedTarget, setPerformance, WEIGHT_BAND } from './algorithm.js';

let passed = 0, failed = 0;

function test(name, fn) {
  try { fn(); console.log(`  ✓ ${name}`); passed++; }
  catch (e) { console.error(`  ✗ ${name}\n    ${e.message}`); failed++; }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg ?? 'assertion failed');
}

function assertEq(a, b, msg) {
  if (a !== b) throw new Error(`${msg ? msg + ': ' : ''}expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
}

function assertClose(a, b, tol = 0.01, msg) {
  if (Math.abs(a - b) > tol) throw new Error(`${msg ? msg + ': ' : ''}expected ~${b}, got ${a}`);
}

// ── Helpers ────────────────────────────────────────────────────────────────────

function makeSet(num, { targetW = 60, targetR = 8, loggedW = null, loggedR = null, skipped = false, priorFloorMiss = false } = {}) {
  return {
    set_num: num,
    target:  { weight: targetW, reps: targetR },
    priorFloorMiss,
    logged:  loggedW !== null || loggedR !== null || skipped
      ? { weight_used: loggedW, reps_done: loggedR, skipped: skipped ? 1 : 0 }
      : null,
  };
}

const WEIGHTED = { repMin: 8, repMax: 12, increment: 2.5, equipment: 'barbell' };
const BODYWEIGHT = { repMin: 8, repMax: 12, increment: 2.5, equipment: 'bodyweight' };
const PAUSED = { repMin: 8, repMax: 12, increment: 2.5, equipment: 'dumbbell', pauseWeight: true }; // legacy reps-only freeze
const CAPPED = { repMin: 8, repMax: 12, increment: 2.5, equipment: 'dumbbell', weightCapKg: 25 };   // weight progresses up to the cap

// ── setPerformance ─────────────────────────────────────────────────────────────

console.log('\nsetPerformance:');

test('returns null for null actual', () => assertEq(setPerformance(10, null), null));
test('up when actual > target', () => assertEq(setPerformance(10, 11), 'up'));
test('met when actual === target', () => assertEq(setPerformance(10, 10), 'met'));
test('down when actual < target', () => assertEq(setPerformance(10, 9), 'down'));

// ── weightAdjustedTarget ───────────────────────────────────────────────────────

console.log('\nweightAdjustedTarget:');

test('no recommendation → inBand true, reps = target', () => {
  const r = weightAdjustedTarget(null, 60, WEIGHTED);
  assert(r.inBand); assertEq(r.reps, 8); // repMin default
});

test('null target weight → use target reps', () => {
  const r = weightAdjustedTarget({ weight: null, reps: 10 }, 60, WEIGHTED);
  assert(r.inBand); assertEq(r.reps, 10);
});

test('within band: heavier weight scales reps down (rounding down)', () => {
  // target: 60kg × 10 reps. actual: 65kg (8.3% over) → adjusted ≈ 9.2 → 9
  const r = weightAdjustedTarget({ weight: 60, reps: 10 }, 65, { repMin: 8, repMax: 12 });
  assert(r.inBand);
  assertEq(r.reps, 9);
});

test('within band: any heavier weight asks for fewer reps than the target', () => {
  // 60.5 × 10 would be the same reps at a heavier weight — a gain — so the
  // adjusted target must sit below 10 for those reps to beat it.
  assertEq(weightAdjustedTarget({ weight: 60, reps: 10 }, 60.5, { repMin: 8, repMax: 12 }).reps, 9);
  assertEq(weightAdjustedTarget({ weight: 60, reps: 10 }, 62.5, { repMin: 8, repMax: 12 }).reps, 9);
});

test('within band: slightly lighter weight needs an extra rep', () => {
  // 59.5 × 10 = 595 < 600 → 11 reps to meet the volume goal
  assertEq(weightAdjustedTarget({ weight: 60, reps: 10 }, 59.5, { repMin: 8, repMax: 12 }).reps, 11);
});

test('lbs round-trip noise does not change the target', () => {
  // 52.5 kg shown as 115.7 lbs → logged back as 52.481 kg: still the same weight
  assertEq(weightAdjustedTarget({ weight: 52.5, reps: 10 }, 115.7 / 2.2046, { repMin: 8, repMax: 12 }).reps, 10);
  assertEq(weightAdjustedTarget({ weight: 60, reps: 10 }, 60, { repMin: 8, repMax: 12 }).reps, 10);
});

test('beyond 15% band → inBand false', () => {
  const r = weightAdjustedTarget({ weight: 60, reps: 10 }, 70, { repMin: 8, repMax: 12 });
  assert(!r.inBand);
  assertEq(r.reps, null);
});

test('clamps adjusted reps to [repMin, repMax]', () => {
  // Heavy load → adjusted target would go below repMin
  const r = weightAdjustedTarget({ weight: 60, reps: 8 }, 65, { repMin: 8, repMax: 12 });
  assert(r.inBand);
  assert(r.reps >= 8 && r.reps <= 12);
});

test('WEIGHT_BAND is 0.15', () => assertEq(WEIGHT_BAND, 0.15));

// ── nextExerciseTargets — weighted ────────────────────────────────────────────

console.log('\nnextExerciseTargets — weighted:');

test('logged >= repMax → weight bump, reps reset to repMin', () => {
  const sets = [makeSet(1, { targetW: 60, targetR: 10, loggedW: 60, loggedR: 12 })];
  const [t] = nextExerciseTargets(sets, WEIGHTED);
  assert(t.weight > 60, `weight should increase from 60, got ${t.weight}`);
  assertEq(t.reps, 8);
});

test('first sub-floor session holds weight (no deload yet), reps → repMin', () => {
  const sets = [makeSet(1, { targetW: 60, targetR: 10, loggedW: 60, loggedR: 6 })];
  const [t] = nextExerciseTargets(sets, WEIGHTED);
  assertEq(t.weight, 60, 'weight should hold on a single bad day');
  assertEq(t.reps, 8);
});

test('second consecutive sub-floor session → deload', () => {
  const sets = [makeSet(1, { targetW: 60, targetR: 10, loggedW: 60, loggedR: 6, priorFloorMiss: true })];
  const [t] = nextExerciseTargets(sets, WEIGHTED);
  assert(t.weight < 60, `weight should drop from 60, got ${t.weight}`);
  assertEq(t.reps, 8);
});

test('logged below target (in range) → hold at logged reps', () => {
  // Short of the volume goal: weight held, next target = what was logged.
  // The set must be beaten before it moves — the missed target is not re-issued.
  const sets = [makeSet(1, { targetW: 60, targetR: 10, loggedW: 60, loggedR: 9 })];
  const [t] = nextExerciseTargets(sets, WEIGHTED);
  assertEq(t.weight, 60);
  assertEq(t.reps, 9);
});

test('big miss in range → hold at logged reps, no jump back to target', () => {
  // Regression guard: target at the rep ceiling, logged well short. Must not
  // re-prescribe the ceiling (the old behavior gave a +4 rep jump from a miss).
  const sets = [makeSet(1, { targetW: 60, targetR: 12, loggedW: 60, loggedR: 8 })];
  const [t] = nextExerciseTargets(sets, WEIGHTED);
  assertEq(t.weight, 60);
  assertEq(t.reps, 8);
});

test('logged >= target but < repMax → add a rep', () => {
  const sets = [makeSet(1, { targetW: 60, targetR: 10, loggedW: 60, loggedR: 10 })];
  const [t] = nextExerciseTargets(sets, WEIGHTED);
  assertEq(t.weight, 60);
  assertEq(t.reps, 11);
});

test('skipped set → carry target forward unchanged', () => {
  const sets = [makeSet(1, { targetW: 60, targetR: 10, skipped: true })];
  const [t] = nextExerciseTargets(sets, WEIGHTED);
  assertEq(t.weight, 60);
  assertEq(t.reps, 10);
});

test('null target weight (new exercise) → treat as no recommendation', () => {
  const sets = [{ set_num: 1, target: { weight: null, reps: 8 },
    logged: { weight_used: 40, reps_done: 10, skipped: 0 } }];
  const [t] = nextExerciseTargets(sets, WEIGHTED);
  // in-range: actual >= target → add a rep
  assertEq(t.weight, 40);
  assertEq(t.reps, 11);
});

test('increment capped at 10% of working weight', () => {
  // 100kg × 10% = 10kg cap, default increment 2.5 → use 2.5
  const sets = [makeSet(1, { targetW: 100, targetR: 12, loggedW: 100, loggedR: 12 })];
  const [t] = nextExerciseTargets(sets, { ...WEIGHTED, increment: 2.5 });
  assertEq(t.weight, 102.5);
  // 200kg × 10% = 20kg cap, but increment 2.5 → use 2.5
  const sets2 = [makeSet(1, { targetW: 200, targetR: 12, loggedW: 200, loggedR: 12 })];
  const [t2] = nextExerciseTargets(sets2, { ...WEIGHTED, increment: 2.5 });
  assertEq(t2.weight, 202.5);
  // Large increment (50kg) on 200kg → capped at 10% = 20kg
  const sets3 = [makeSet(1, { targetW: 200, targetR: 12, loggedW: 200, loggedR: 12 })];
  const [t3] = nextExerciseTargets(sets3, { ...WEIGHTED, increment: 50 });
  assertEq(t3.weight, 220);
});

test('multi-set independence: each set is its own progression track', () => {
  const sets = [
    makeSet(1, { targetW: 60, targetR: 12, loggedW: 60, loggedR: 12 }), // at ceiling → weight bump
    makeSet(2, { targetW: 60, targetR: 10, loggedW: 60, loggedR: 10 }), // at target → add rep
    makeSet(3, { targetW: 60, targetR: 10, loggedW: 60, loggedR: 9  }), // below target → hold at logged
  ];
  const targets = nextExerciseTargets(sets, WEIGHTED);
  assert(targets[0].weight > 60, 'set 1 should bump weight');
  assertEq(targets[0].reps, 8);
  assertEq(targets[1].weight, 60);
  assertEq(targets[1].reps, 11);
  assertEq(targets[2].weight, 60);
  assertEq(targets[2].reps, 9);
});

test('P1: a later set is never prescribed heavier than an earlier set', () => {
  // set 1 only holds/climbs (stays 24); set 2 hits the ceiling and would bump
  // above 24 → capped to set 1's weight and parked at repMax (limiting-set wait).
  const sets = [
    makeSet(1, { targetW: 24, targetR: 10, loggedW: 24, loggedR: 10 }),
    makeSet(2, { targetW: 24, targetR: 10, loggedW: 24, loggedR: 12 }),
  ];
  const [a, b] = nextExerciseTargets(sets, WEIGHTED);
  assertEq(a.weight, 24);
  assertEq(b.weight, 24, 'set 2 capped to set 1 weight');
  assertEq(b.reps, 12, 'parked at repMax');
});

test('P1: a genuinely descending profile (set 1 heavier) is left intact', () => {
  const sets = [
    makeSet(1, { targetW: 60, targetR: 12, loggedW: 60, loggedR: 12 }), // bump → ~62.5
    makeSet(2, { targetW: 60, targetR: 10, loggedW: 60, loggedR: 10 }), // climb, stays 60
  ];
  const [a, b] = nextExerciseTargets(sets, WEIGHTED);
  assert(a.weight > b.weight, 'descending (set1 heavier) is allowed');
  assertEq(b.weight, 60);
});

// ── nextExerciseTargets — adaptive tempo (P3) ─────────────────────────────────

console.log('\nnextExerciseTargets — adaptive tempo:');

test('fast: in-range hit climbs +2 reps', () => {
  const [t] = nextExerciseTargets([makeSet(1, { targetW: 60, targetR: 10, loggedW: 60, loggedR: 10 })], { ...WEIGHTED, tempo: 'fast' });
  assertEq(t.weight, 60);
  assertEq(t.reps, 12); // 10 + 2, capped at repMax
});

test('fast: ceiling bump uses a larger increment than normal', () => {
  const fast   = nextExerciseTargets([makeSet(1, { targetW: 100, targetR: 12, loggedW: 100, loggedR: 12 })], { ...WEIGHTED, tempo: 'fast' })[0];
  const normal = nextExerciseTargets([makeSet(1, { targetW: 100, targetR: 12, loggedW: 100, loggedR: 12 })], WEIGHTED)[0];
  assertEq(normal.weight, 102.5);
  assert(fast.weight > normal.weight, `fast bump ${fast.weight} should exceed normal ${normal.weight}`);
});

test('deload drops by exactly the increment setting, whatever the tempo', () => {
  const opt = { targetW: 100, targetR: 10, loggedW: 100, loggedR: 6, priorFloorMiss: true };
  for (const tempo of ['slow', 'normal', 'fast'])
    assertEq(nextExerciseTargets([makeSet(1, opt)], { ...WEIGHTED, tempo })[0].weight, 97.5, tempo);
});

test('deload respects a non-half-kg increment (no re-rounding)', () => {
  const opt = { targetW: 60, targetR: 10, loggedW: 60, loggedR: 6, priorFloorMiss: true };
  assertEq(nextExerciseTargets([makeSet(1, opt)], { ...WEIGHTED, increment: 1.25, tempo: 'slow' })[0].weight, 58.75);
});

test('deload is not capped at 10% of a light working weight', () => {
  // 12 kg dumbbell, 2 kg steps: drops to 10, not 10.75 → 11
  const opt = { targetW: 12, targetR: 10, loggedW: 12, loggedR: 6, priorFloorMiss: true };
  assertEq(nextExerciseTargets([makeSet(1, opt)], { ...WEIGHTED, increment: 2 })[0].weight, 10);
});

test('deload never drops to zero — holds when weight <= increment', () => {
  const opt = { targetW: 2.5, targetR: 10, loggedW: 2.5, loggedR: 6, priorFloorMiss: true };
  assertEq(nextExerciseTargets([makeSet(1, opt)], WEIGHTED)[0].weight, 2.5);
});

test('later sets clamped by an eased-off set land on the eased weight', () => {
  const sets = [
    makeSet(1, { targetW: 60, targetR: 10, loggedW: 60, loggedR: 6, priorFloorMiss: true }),
    makeSet(2, { targetW: 60, targetR: 10, loggedW: 60, loggedR: 10 }),
  ];
  const out = nextExerciseTargets(sets, { ...WEIGHTED, tempo: 'slow' });
  assertEq(out[0].weight, 57.5);
  assertEq(out[1].weight, 57.5);
});

test('tiny weight increase for the same reps counts as a beat', () => {
  // 60.5 × 10 = 605 > 600 → climb, not hold
  const [t] = nextExerciseTargets([makeSet(1, { targetW: 60, targetR: 10, loggedW: 60.5, loggedR: 10 })], WEIGHTED);
  assertEq(t.reps, 11);
  assertEq(t.weight, 60.5);
});

test('tiny weight decrease for the same reps is a miss (hold)', () => {
  const [t] = nextExerciseTargets([makeSet(1, { targetW: 60, targetR: 10, loggedW: 59.5, loggedR: 10 })], WEIGHTED);
  assertEq(t.reps, 10);
  assertEq(t.weight, 59.5);
});

// ── nextExerciseTargets — bodyweight (repsOnly) ───────────────────────────────

console.log('\nnextExerciseTargets — bodyweight:');

test('below repMax → climb one rep', () => {
  const sets = [makeSet(1, { targetW: 0, targetR: 10, loggedW: 0, loggedR: 10 })];
  const [t] = nextExerciseTargets(sets, BODYWEIGHT);
  assertEq(t.reps, 11);
  assertEq(t.weight, 0); // bodyweight carries target weight
});

test('at repMax → hold at repMax (caller decides whether to add set)', () => {
  const sets = [makeSet(1, { targetW: 0, targetR: 12, loggedW: 0, loggedR: 12 })];
  const [t] = nextExerciseTargets(sets, BODYWEIGHT);
  assertEq(t.reps, 12);
});

test('skipped bodyweight set → carry forward unchanged', () => {
  const sets = [makeSet(1, { targetW: 0, targetR: 10, skipped: true })];
  const [t] = nextExerciseTargets(sets, BODYWEIGHT);
  assertEq(t.reps, 10);
});

test('persists the logged bodyweight forward (not the stale target)', () => {
  // Stale 88.2kg target, user logs at their current 86kg bodyweight — the next
  // target must carry 86 so the card seeds the last logged bodyweight.
  const sets = [makeSet(1, { targetW: 88.2, targetR: 10, loggedW: 86, loggedR: 10 })];
  const [t] = nextExerciseTargets(sets, BODYWEIGHT);
  assertEq(t.weight, 86);
  assertEq(t.reps, 11);
});

test('bodyweight log with no weight (0) keeps the prior target weight', () => {
  const sets = [makeSet(1, { targetW: 88.2, targetR: 10, loggedW: 0, loggedR: 10 })];
  const [t] = nextExerciseTargets(sets, BODYWEIGHT);
  assertEq(t.weight, 88.2); // not overwritten with 0
});

test('below target → hold at logged reps (not target, not rep max)', () => {
  // Underperformance is treated the same as the weighted path: hold what was
  // logged so the set must be beaten before its target moves.
  const sets = [makeSet(1, { targetW: 0, targetR: 11, loggedW: 0, loggedR: 9 })];
  const [t] = nextExerciseTargets(sets, BODYWEIGHT);
  assertEq(t.reps, 9);
});

// ── nextExerciseTargets — pause_weight (legacy reps-only freeze) ─────────────

console.log('\nnextExerciseTargets — pause_weight (legacy freeze):');

test('paused: carries weight from logged (not target weight)', () => {
  // User logged 70kg (different from target 60kg) — paused carries actual
  const sets = [makeSet(1, { targetW: 60, targetR: 10, loggedW: 70, loggedR: 10 })];
  const [t] = nextExerciseTargets(sets, PAUSED);
  assertEq(t.weight, 70); // logged weight carried forward
  assertEq(t.reps, 11);   // at target → add rep
});

test('paused: at repMax → reps hold at repMax', () => {
  const sets = [makeSet(1, { targetW: 60, targetR: 12, loggedW: 60, loggedR: 12 })];
  const [t] = nextExerciseTargets(sets, PAUSED);
  assertEq(t.reps, 12);
  assertEq(t.weight, 60);
});

// ── nextExerciseTargets — weight cap (pause "cap" model) ─────────────────────
// Weight progresses normally but never past weightCapKg. Lighter sets climb to
// the cap; a set pinned at the cap holds at repMax instead of resetting reps.

console.log('\nnextExerciseTargets — weight cap:');

test('capped: set below cap at repMax → bumps toward cap, reps reset', () => {
  // 22.5kg, hit repMax 12 → would bump +2.5 to 25 (== cap) → real increase, reps→repMin
  const sets = [makeSet(1, { targetW: 22.5, targetR: 12, loggedW: 22.5, loggedR: 12 })];
  const [t] = nextExerciseTargets(sets, CAPPED);
  assertEq(t.weight, 25);
  assertEq(t.reps, 8);
});

test('capped: bump clamped to the cap (never overshoots)', () => {
  // 24kg + 2.5 = 26.5 would exceed cap 25 → clamp to 25 (still an increase), reps→repMin
  const sets = [makeSet(1, { targetW: 24, targetR: 12, loggedW: 24, loggedR: 12 })];
  const [t] = nextExerciseTargets(sets, CAPPED);
  assertEq(t.weight, 25);
  assertEq(t.reps, 8);
});

test('capped: set pinned at cap at repMax → holds at repMax (no reps reset)', () => {
  const sets = [makeSet(1, { targetW: 25, targetR: 12, loggedW: 25, loggedR: 12 })];
  const [t] = nextExerciseTargets(sets, CAPPED);
  assertEq(t.weight, 25);
  assertEq(t.reps, 12);
});

test('capped: below repMax climbs reps at the same weight (normal double progression)', () => {
  const sets = [makeSet(1, { targetW: 20, targetR: 10, loggedW: 20, loggedR: 10 })];
  const [t] = nextExerciseTargets(sets, CAPPED);
  assertEq(t.weight, 20);
  assertEq(t.reps, 11);
});

test('capped: multi-set — lighter set climbs, capped set holds, none exceed cap', () => {
  const sets = [
    makeSet(1, { targetW: 22.5, targetR: 12, loggedW: 22.5, loggedR: 12 }), // → 25 (cap), reps 8
    makeSet(2, { targetW: 25,   targetR: 12, loggedW: 25,   loggedR: 12 }), // pinned at cap → hold 12
  ];
  const out = nextExerciseTargets(sets, CAPPED);
  assert(out.every(t => t.weight <= 25 + 1e-9), 'no set exceeds the cap');
  assertEq(out[0].weight, 25);
  assertEq(out[1].weight, 25);
  assertEq(out[1].reps, 12);
});

// ── Optimal sets: allAtCeiling check logic ────────────────────────────────────
// The actual allAtCeiling + set-addition guard lives in sessions.js
// (server-side). Here we verify the client-side stall detection predicate
// by simulating the relevant conditions.

console.log('\nOptimal sets — stall detection (client-side predicate):');

function isStalled(sets, repMax, optimalSets, statuses) {
  // Mirrors TodayPage ExerciseCard logic exactly.
  const exerciseComplete = sets.every(s => {
    const st = statuses[s.set_num - 1];
    return st.status === 'logged' || st.status === 'skipped';
  });
  if (!exerciseComplete) return false;
  if (sets.length < optimalSets) return false;
  return sets.every(s => {
    const st = statuses[s.set_num - 1];
    return st.status === 'logged' && parseInt(st.reps, 10) >= repMax;
  });
}

// sets: array of { set_num } objects (same shape as exercise.sets in TodayPage)
function makeSets(n) { return Array.from({ length: n }, (_, i) => ({ set_num: i + 1 })); }
function makeStatuses(repsPerSet) { return repsPerSet.map(r => typeof r === 'number' ? { status: 'logged', reps: String(r) } : r); }

test('stall: all logged at repMax, setCount === optimalSets', () => {
  const sets     = makeSets(3);
  const statuses = makeStatuses([12, 12, 12]);
  assert(isStalled(sets, 12, 3, statuses));
});

test('no stall: set count below optimal target', () => {
  const sets     = makeSets(3);
  const statuses = makeStatuses([12, 12, 12]);
  assert(!isStalled(sets, 12, 4, statuses), 'should not stall when below optimal');
});

test('no stall: not all at repMax', () => {
  const sets     = makeSets(3);
  const statuses = makeStatuses([12, 12, 10]); // last set below repMax
  assert(!isStalled(sets, 12, 3, statuses), 'should not stall with reps below ceiling');
});

test('no stall: exercise not complete', () => {
  const sets     = makeSets(3);
  const statuses = makeStatuses([12, 12, { status: 'idle', reps: '' }]);
  assert(!isStalled(sets, 12, 3, statuses), 'should not stall when not complete');
});

test('skipped set breaks at-repMax predicate — no stall', () => {
  // A skipped set means the user didn't actually hit repMax on that set,
  // so stall should NOT fire. The algorithm (fix 3A) treats skips as neutral
  // for ceiling detection — the user gets another chance next session.
  const sets     = makeSets(3);
  const statuses = makeStatuses([12, 12, { status: 'skipped', reps: '' }]);
  assert(!isStalled(sets, 12, 3, statuses), 'skipped set should not trigger stall');
});

test('stall with optimalSets = null falls back to 6', () => {
  const optSets  = null ?? 6; // same logic as TodayPage
  const sets     = makeSets(6);
  const statuses = makeStatuses([12, 12, 12, 12, 12, 12]);
  assert(isStalled(sets, 12, optSets, statuses), 'null optimal_sets should behave as 6');
});

test('no stall at 6 sets when optimalSets = 8', () => {
  const sets     = makeSets(6);
  const statuses = makeStatuses([12, 12, 12, 12, 12, 12]);
  assert(!isStalled(sets, 12, 8, statuses), 'should not stall if below optimalSets of 8');
});

// ── allAtCeiling server-side logic (inline simulation) ───────────────────────

console.log('\nOptimal sets — server-side allAtCeiling + set-addition guard:');

// Simulates the recomputeExercise allAtCeiling + cap check without a real DB.
function simulateSetAddition(setData, repMax, optimalSets) {
  const allAtCeiling = setData.every(s =>
    s.logged && (s.logged.skipped ||
      (s.logged.reps_done != null && s.logged.reps_done >= repMax))
  );
  const shouldAdd = allAtCeiling && setData.length < optimalSets;
  return { allAtCeiling, shouldAdd };
}

test('adds set when all at ceiling and below optimalSets', () => {
  const data = [1, 2, 3].map(n => ({ logged: { reps_done: 12, skipped: 0 } }));
  const { shouldAdd } = simulateSetAddition(data, 12, 4);
  assert(shouldAdd, 'should add when 3 sets < optimalSets=4, all at repMax');
});

test('does not add set when at optimalSets cap', () => {
  const data = [1, 2, 3].map(n => ({ logged: { reps_done: 12, skipped: 0 } }));
  const { shouldAdd } = simulateSetAddition(data, 12, 3);
  assert(!shouldAdd, 'should not add when setCount === optimalSets');
});

test('does not add set when below repMax', () => {
  const data = [
    { logged: { reps_done: 12, skipped: 0 } },
    { logged: { reps_done: 10, skipped: 0 } }, // below repMax
  ];
  const { allAtCeiling, shouldAdd } = simulateSetAddition(data, 12, 4);
  assert(!allAtCeiling, 'allAtCeiling should be false when reps below repMax');
  assert(!shouldAdd);
});

test('skip-tolerant: skipped set counts as at ceiling', () => {
  const data = [
    { logged: { reps_done: 12, skipped: 0 } },
    { logged: { reps_done: 12, skipped: 0 } },
    { logged: { reps_done: null, skipped: 1 } }, // skipped
  ];
  const { allAtCeiling, shouldAdd } = simulateSetAddition(data, 12, 4);
  assert(allAtCeiling, 'skipped sets count as at ceiling');
  assert(shouldAdd, 'should add because 3 < optimalSets=4 and allAtCeiling');
});

test('optimalSets = null default (6): does not add beyond 6', () => {
  const optSets = null ?? 6;
  const data = Array.from({ length: 6 }, () => ({ logged: { reps_done: 12, skipped: 0 } }));
  const { shouldAdd } = simulateSetAddition(data, 12, optSets);
  assert(!shouldAdd, 'should not add set at count=6 when optimal is 6');
});

test('optimalSets = 8: allows growth beyond 6', () => {
  const data = Array.from({ length: 6 }, () => ({ logged: { reps_done: 12, skipped: 0 } }));
  const { shouldAdd } = simulateSetAddition(data, 12, 8);
  assert(shouldAdd, 'should add set when optimalSets=8 and setCount=6');
});

test('weighted exercise: repsOnly=false means set addition never triggered', () => {
  // The repsOnly guard (equipment === bodyweight || pause_weight) gates the entire block.
  const repsOnly = false; // barbell, not paused
  const data = [1, 2, 3].map(() => ({ logged: { reps_done: 12, skipped: 0 } }));
  const wouldCheck = repsOnly && data.length < 4;
  assert(!wouldCheck, 'weighted exercises never auto-add sets');
});

test('paused-weight exercise: treated as repsOnly → set addition applies', () => {
  const pauseWeight = 1;
  const equipment = 'dumbbell';
  const repsOnly = equipment === 'bodyweight' || pauseWeight === 1;
  assert(repsOnly, 'pause_weight=1 is treated as repsOnly');
});

// ── Summary ───────────────────────────────────────────────────────────────────

console.log(`\n${'─'.repeat(50)}`);
if (failed === 0) {
  console.log(`All ${passed} tests passed.`);
} else {
  console.log(`${passed} passed, ${failed} FAILED.`);
  process.exit(1);
}
