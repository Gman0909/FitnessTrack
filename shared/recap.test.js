// Recap verdict tests — run with: node shared/recap.test.js
import { liftVerdict, summarizeVerdicts, capVerdictToTargets, floorVerdictToTargets, liftDisplay } from './recap.js';

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log(`  ✓ ${name}`); passed++; }
  catch (e) { console.error(`  ✗ ${name}\n    ${e.message}`); failed++; }
}
function assertEq(a, b, msg) {
  if (a !== b) throw new Error(`${msg ? msg + ': ' : ''}expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
}

console.log('\nliftVerdict:');

test('no prior → new', () => assertEq(liftVerdict({ topW: 20, vol: 200, reps: 10 }, null), 'new'));

test('heavier top set → up (even with reset reps)', () =>
  assertEq(liftVerdict({ topW: 22.5, vol: 180, reps: 8 }, { topW: 20, vol: 240, reps: 12 }), 'up'));

test('lighter top set → eased (deload)', () =>
  assertEq(liftVerdict({ topW: 19, vol: 190, reps: 10 }, { topW: 20, vol: 200, reps: 10 }), 'eased'));

test('same weight, more volume → up', () =>
  assertEq(liftVerdict({ topW: 20, vol: 220, reps: 11 }, { topW: 20, vol: 200, reps: 10 }), 'up'));

test('same weight, less volume → down', () =>
  assertEq(liftVerdict({ topW: 20, vol: 180, reps: 9 }, { topW: 20, vol: 200, reps: 10 }), 'down'));

test('same weight, equal volume → held', () =>
  assertEq(liftVerdict({ topW: 20, vol: 200, reps: 10 }, { topW: 20, vol: 200, reps: 10 }), 'held'));

test('bodyweight: more reps → up', () =>
  assertEq(liftVerdict({ topW: 0, vol: 0, reps: 26 }, { topW: 0, vol: 0, reps: 24 }, { isBodyweight: true }), 'up'));

test('bodyweight: fewer reps → down', () =>
  assertEq(liftVerdict({ topW: 0, vol: 0, reps: 22 }, { topW: 0, vol: 0, reps: 24 }, { isBodyweight: true }), 'down'));

console.log('\ncapVerdictToTargets:');

test('up + missed every target → held', () =>
  assertEq(capVerdictToTargets('up', true), 'held'));

test('up + met a target → up (unchanged)', () =>
  assertEq(capVerdictToTargets('up', false), 'up'));

test('non-up verdicts pass through even when every target missed', () => {
  assertEq(capVerdictToTargets('down', true), 'down');
  assertEq(capVerdictToTargets('eased', true), 'eased');
  assertEq(capVerdictToTargets('held', true), 'held');
  assertEq(capVerdictToTargets('new', true), 'new');
});

console.log('\nfloorVerdictToTargets:');

test('down + met every target → held', () =>
  assertEq(floorVerdictToTargets('down', true), 'held'));

test('down + missed a target → down (unchanged)', () =>
  assertEq(floorVerdictToTargets('down', false), 'down'));

test('non-down verdicts pass through even when every target met', () => {
  assertEq(floorVerdictToTargets('up', true), 'up');
  assertEq(floorVerdictToTargets('eased', true), 'eased');
  assertEq(floorVerdictToTargets('held', true), 'held');
  assertEq(floorVerdictToTargets('new', true), 'new');
});

console.log('\nliftDisplay:');

const S = (w, ...reps) => reps.map(r => ({ weight: w, reps: r }));

test('same weight, best set dropped but total rose → per-set reps with directions', () => {
  // The real case: 41×12/9/5 → 41×10/10/8 is ▲ on volume; the top set alone reads 12 → 10.
  const t = S(41, 10, 10, 8), p = S(41, 12, 9, 5);
  assertEq(liftVerdict({ topW: 41, vol: 1148, reps: 28 }, { topW: 41, vol: 1066, reps: 26 }), 'up');
  const d = liftDisplay(t, p);
  assertEq(d.basis, 'sets'); assertEq(d.weight, 41);
  assertEq(d.prev.join('/'), '12/9/5');
  assertEq(d.this.map(s => `${s.reps}${s.dir[0]}`).join('/'), '10d/10u/8u');
});

test('no prior → top', () => assertEq(liftDisplay(S(41, 10), null).basis, 'top'));

test('top weight changed → top (the weight is the story)', () =>
  assertEq(liftDisplay(S(43, 8, 8), S(41, 12, 12)).basis, 'top'));

test('extra set this week has no direction', () => {
  const d = liftDisplay(S(20, 10, 10, 9), S(20, 10, 10));
  assertEq(d.this[2].dir, null); assertEq(d.this[0].dir, 'same');
});

test('more than MAX_SETS_SHOWN sets → total reps', () => {
  const d = liftDisplay(S(20, 8, 8, 8, 8, 8), S(20, 8, 8, 8, 8, 7));
  assertEq(d.basis, 'reps'); assertEq(d.prev, 39); assertEq(d.this, 40); assertEq(d.weight, 20);
});

test('same top weight but mixed set weights → volume', () => {
  const d = liftDisplay([{ weight: 40, reps: 10 }, { weight: 35, reps: 10 }], S(40, 10, 9));
  assertEq(d.basis, 'volume'); assertEq(d.prev, 760); assertEq(d.this, 750);
});

test('bodyweight: per-set reps, weight null, ignores weight column', () => {
  const d = liftDisplay(S(null, 12, 10), S(null, 12, 9), { isBodyweight: true });
  assertEq(d.basis, 'sets'); assertEq(d.weight, null); assertEq(d.this[1].dir, 'up');
});

console.log('\nsummarizeVerdicts:');

test('counts and comparable total exclude new', () => {
  const s = summarizeVerdicts(['up', 'up', 'held', 'eased', 'down', 'new']);
  assertEq(s.up, 2); assertEq(s.comparable, 5); assertEq(s.total, 6);
});

console.log(`\n${'─'.repeat(50)}`);
if (failed === 0) console.log(`All ${passed} tests passed.`);
else { console.log(`${passed} passed, ${failed} FAILED.`); process.exit(1); }
