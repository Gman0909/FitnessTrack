import { Router } from 'express';
import db from '../db.js';
import { nextExerciseTargets, weightAdjustedTarget, setPerformance } from '../../shared/algorithm.js';
import { liftVerdict, summarizeVerdicts, capVerdictToTargets, floorVerdictToTargets, liftDisplay } from '../../shared/recap.js';
import { slotDone } from '../../shared/slotDone.js';
import { effectiveSetCount, recordSetCount, clearSetCountAt } from '../setCounts.js';
import { utcToday, addDays } from '../localDate.js';
import { check, isInt, isNum, LIMITS } from '../validate.js';

const router = Router();

const addDay = dateStr => addDays(dateStr, 1);

// ── History-derived progression signals ──────────────────────────────────────

// Most recent logged reps for a set, from a session strictly before the given
// one — drives the 2nd-consecutive-sub-floor deload (P2).
const priorSetReps = db.prepare(`
  SELECT ls.reps_done FROM logged_sets ls JOIN sessions s ON s.id = ls.session_id
  WHERE ls.exercise_id = @ex AND ls.set_num = @set AND s.plan_id IS @plan
    AND s.user_id = @user AND ls.skipped = 0 AND ls.reps_done IS NOT NULL
    AND s.date IS NOT NULL AND (s.date < @date OR (s.date = @date AND s.id < @id))
  ORDER BY s.date DESC, s.id DESC LIMIT 1
`);

const loggedForRatio = db.prepare(`
  SELECT set_num, weight_used, reps_done FROM logged_sets
  WHERE session_id = ? AND exercise_id = ? AND skipped = 0
    AND reps_done IS NOT NULL AND weight_used IS NOT NULL
`);
const targetAsOf = db.prepare(`
  SELECT weight, reps FROM set_targets
  WHERE exercise_id = ? AND set_num = ? AND plan_id IS ? AND valid_from <= ?
  ORDER BY is_suggestion ASC, valid_from DESC LIMIT 1
`);
// Volume ratio (logged / target) for one exercise in one past session.
function sessionVolumeRatio(sessId, sessDate, planId, exerciseId) {
  const logged = loggedForRatio.all(sessId, exerciseId);
  if (!logged.length) return null;
  let actual = 0, target = 0;
  for (const l of logged) {
    actual += l.weight_used * l.reps_done;
    const t = targetAsOf.get(exerciseId, l.set_num, planId, sessDate);
    if (t && t.weight != null && t.weight > 0) target += t.weight * t.reps;
  }
  return target > 0 ? actual / target : null;
}

const priorSessionsForTempo = db.prepare(`
  SELECT DISTINCT s.id, s.date FROM sessions s
  JOIN logged_sets ls ON ls.session_id = s.id
  WHERE ls.exercise_id = @ex AND s.plan_id IS @plan AND s.user_id = @user
    AND s.date IS NOT NULL AND (s.date < @date OR (s.date = @date AND s.id < @id))
  ORDER BY s.date DESC, s.id DESC LIMIT 2
`);
// Objective progression tempo from the two most recent completed sessions of
// this exercise before the current one: two straight beats → fast, two straight
// shortfalls → slow, else normal. Bodyweight has no volume axis → always normal.
// `known` is false when there isn't enough history to judge (the tempo then
// defaults to normal) — the deload check only counts lifts it can judge.
export function exerciseTempoInfo(planId, exerciseId, userId, sessId, sessDate, repsOnly) {
  if (repsOnly) return { tempo: 'normal', known: false };
  const prior = priorSessionsForTempo.all({ ex: exerciseId, plan: planId, user: userId, date: sessDate, id: sessId });
  const ratios = prior.map(p => sessionVolumeRatio(p.id, p.date, planId, exerciseId)).filter(r => r != null);
  if (ratios.length < 2) return { tempo: 'normal', known: false };
  if (ratios.every(r => r > 1.02)) return { tempo: 'fast', known: true };
  if (ratios.every(r => r < 0.98)) return { tempo: 'slow', known: true };
  return { tempo: 'normal', known: true };
}
function exerciseTempo(planId, exerciseId, userId, sessId, sessDate, repsOnly) {
  return exerciseTempoInfo(planId, exerciseId, userId, sessId, sessDate, repsOnly).tempo;
}

// ── Double-progression recompute ──────────────────────────────────────────────
// Re-derives one exercise's next-session targets from how the user actually
// performed this session. Runs whenever the exercise's logged sets change.
//   - Exercise complete (every scheduled set logged or skipped) → write the
//     next-session per-set targets at valid_from = session.date + 1.
//   - Not complete → remove any targets a prior completion produced.
// Pure performance-based: no check-ins, no subjective modifiers.
export function recomputeExercise(session, exerciseId, today = utcToday()) {
  const planId = session.plan_id ?? null;
  const sched = db.prepare(`
    SELECT s.set_count, e.equipment,
           COALESCE(ues.default_increment, e.default_increment) AS default_increment,
           COALESCE(ues.rep_min, e.rep_min) AS rep_min,
           COALESCE(ues.rep_max, e.rep_max) AS rep_max,
           COALESCE(ues.pause_weight, 0)    AS pause_weight,
           ues.pause_cap_kg                 AS pause_cap_kg,
           COALESCE(ues.optimal_sets, 6)    AS optimal_sets
    FROM schedule s JOIN exercises e ON e.id = s.exercise_id
    LEFT JOIN user_exercise_settings ues ON ues.exercise_id = e.id AND ues.user_id = ?
    WHERE s.plan_id IS ? AND s.day_of_week = ? AND s.exercise_id = ?
  `).get(session.user_id, planId, session.session_dow, exerciseId);
  if (!sched) return;
  // A paused exercise with a stored cap progresses weight up to the cap (not
  // reps-only). Bodyweight, and legacy paused rows without a cap, stay reps-only.
  const capped   = sched.pause_weight === 1 && sched.pause_cap_kg != null;
  const repsOnly = sched.equipment === 'bodyweight' || (sched.pause_weight === 1 && sched.pause_cap_kg == null);
  const weightCap = capped ? sched.pause_cap_kg : null;

  const sessionDateStr = session.date ?? today;
  const nextDayStr = addDay(sessionDateStr);
  const tempo = exerciseTempo(planId, exerciseId, session.user_id, session.id, sessionDateStr, repsOnly);
  const setCount = effectiveSetCount(planId, session.session_dow, exerciseId, sessionDateStr, sched.set_count);

  const logged = db.prepare(
    'SELECT set_num, weight_used, reps_done, skipped FROM logged_sets WHERE session_id = ? AND exercise_id = ?'
  ).all(session.id, exerciseId);
  const loggedBySet = new Map(logged.map(l => [l.set_num, l]));

  // Look up expected targets BEFORE clearing them. The upper bound is
  // nextDayStr rather than sessionDateStr so that a same-day earlier session
  // that already completed this exercise can inform this computation — the
  // delete below then makes this session the authoritative writer for tomorrow.
  const getExpected = db.prepare(`
    SELECT weight, reps FROM set_targets
    WHERE exercise_id = ? AND set_num = ? AND plan_id IS ? AND valid_from <= ?
    ORDER BY is_suggestion ASC, valid_from DESC LIMIT 1
  `);
  const expectedBySet = new Map();
  for (let i = 1; i <= setCount; i++)
    expectedBySet.set(i, getExpected.get(exerciseId, i, planId, nextDayStr));

  // Clear previously-written next-session targets unconditionally — keeps
  // re-logging idempotent. When two sessions share an exercise and are logged
  // on the same calendar day, the session with the higher id (created/logged
  // later) runs last and its targets win.
  db.prepare(
    'DELETE FROM set_targets WHERE exercise_id = ? AND plan_id IS ? AND valid_from = ? AND is_suggestion = 0'
  ).run(exerciseId, planId, nextDayStr);
  clearSetCountAt(planId, session.session_dow, exerciseId, nextDayStr);

  let complete = true;
  for (let i = 1; i <= setCount; i++) {
    const l = loggedBySet.get(i);
    if (!l || (!l.skipped && l.reps_done == null)) { complete = false; break; }
  }
  if (!complete) return;

  const setData = [];
  for (let i = 1; i <= setCount; i++) {
    const exp = expectedBySet.get(i);
    const prior = priorSetReps.get({ ex: exerciseId, set: i, plan: planId, user: session.user_id, date: sessionDateStr, id: session.id });
    setData.push({
      set_num: i,
      target:  exp ?? { weight: null, reps: sched.rep_min },
      logged:  loggedBySet.get(i),
      priorFloorMiss: prior != null && prior.reps_done < sched.rep_min,
    });
  }

  const nextTargets = nextExerciseTargets(setData, {
    repMin: sched.rep_min, repMax: sched.rep_max,
    increment: sched.default_increment ?? 2.5, equipment: sched.equipment,
    pauseWeight: repsOnly, weightCapKg: weightCap, tempo,
  });

  const writeTarget = db.prepare(
    'INSERT INTO set_targets (exercise_id, set_num, weight, reps, valid_from, plan_id, is_suggestion) VALUES (?, ?, ?, ?, ?, ?, 0)'
  );
  for (const t of nextTargets)
    writeTarget.run(exerciseId, t.set_num, t.weight ?? null, t.reps, nextDayStr, planId);

  // Double progression's set-addition escape hatch: when there's no more weight
  // to add and every set has reached the rep ceiling, add a set (cap optimal_sets).
  // Reps-only (bodyweight/legacy freeze) has no weight axis at all; a capped
  // exercise additionally requires every set to be pinned at the cap — a set still
  // climbing toward it isn't stuck yet. Skipped sets are neutral throughout.
  if ((repsOnly || capped) && setCount < sched.optimal_sets) {
    const atCeiling = s =>
      s.logged && (s.logged.skipped ||
        (s.logged.reps_done != null && s.logged.reps_done >= sched.rep_max));
    const atCap = (s, i) => !capped || s.logged?.skipped ||
      (nextTargets[i]?.weight != null && nextTargets[i].weight >= weightCap - 0.001);
    const allStuck = setData.every((s, i) => atCeiling(s) && atCap(s, i));
    if (allStuck) {
      recordSetCount(planId, session.session_dow, exerciseId, setCount + 1, nextDayStr);
      writeTarget.run(exerciseId, setCount + 1, nextTargets.at(-1)?.weight ?? null, sched.rep_min, nextDayStr, planId);
    }
  }
}

// Mark the session complete when the whole day's schedule is logged/skipped.
function updateCompletion(session, today = utcToday()) {
  const planId   = session.plan_id ?? null;
  const sessDate = session.date ?? today;

  // Expected sets = the count effective for this session's date, per exercise.
  // A set the algorithm appended for a later session has a future valid_from
  // and is excluded automatically — it never counts against this session.
  const sched = db.prepare(
    'SELECT exercise_id, set_count FROM schedule WHERE plan_id IS ? AND day_of_week = ?'
  ).all(planId, session.session_dow);
  let expected = 0;
  for (const row of sched)
    expected += effectiveSetCount(planId, session.session_dow, row.exercise_id, sessDate, row.set_count);

  const done = db.prepare(
    'SELECT COUNT(*) AS n FROM logged_sets WHERE session_id = ? AND (skipped = 1 OR reps_done IS NOT NULL)'
  ).get(session.id).n;
  if (expected > 0 && done >= expected)
    db.prepare('UPDATE sessions SET checked_in = 1, unlocked = 0 WHERE id = ?').run(session.id);
  else
    db.prepare('UPDATE sessions SET checked_in = 0 WHERE id = ?').run(session.id);
}

// ── Slot endpoint — position-based session access ─────────────────────────────
// Returns { session, is_current, is_locked } for (plan_id, week_num, session_dow).
// Creates the session (with today's date) only when accessing the current slot.

router.get('/slot', (req, res) => {
  const { plan_id, week, dow } = req.query;
  if (!plan_id || week == null || dow == null)
    return res.status(400).json({ error: 'Missing params' });

  const planId     = parseInt(plan_id, 10);
  const weekNum    = parseInt(week,    10);
  const sessionDow = parseInt(dow,     10);
  const userId     = req.user.id;

  const plan = db.prepare('SELECT * FROM workout_plans WHERE id = ? AND user_id = ?').get(planId, userId);
  if (!plan) return res.status(404).json({ error: 'Plan not found' });

  const planDays = db.prepare(
    'SELECT day_of_week FROM plan_days WHERE plan_id = ? ORDER BY day_of_week'
  ).all(planId).map(r => r.day_of_week);

  if (!planDays.includes(sessionDow))
    return res.status(400).json({ error: 'Day not in plan' });

  const getSlotSession = db.prepare(`
    SELECT s.* FROM sessions s
    WHERE s.plan_id = ? AND s.week_num = ? AND s.session_dow = ? AND s.user_id = ?
  `);

  // Find current slot: first (week, dow) in sequence not yet workout-complete
  const maxScan   = Math.max(plan.week_count ?? 4, weekNum) + 1;
  let currentWeek = null, currentDow = null;
  outer: for (let w = 1; w <= maxScan; w++) {
    for (const d of planDays) {
      const s = getSlotSession.get(planId, w, d, userId);
      if (!slotDone(s)) { currentWeek = w; currentDow = d; break outer; }
    }
  }

  // Determine slot position relative to current
  const dayLen   = planDays.length;
  const reqIdx   = (weekNum - 1) * dayLen + planDays.indexOf(sessionDow);
  const curIdx   = currentWeek != null ? (currentWeek - 1) * dayLen + planDays.indexOf(currentDow) : Infinity;
  const isCurrent = currentWeek === weekNum && currentDow === sessionDow;
  const isLocked  = reqIdx > curIdx;

  let session = getSlotSession.get(planId, weekNum, sessionDow, userId);

  if (!session && !isLocked) {
    // Create with date = NULL. The session's date is stamped only when the
    // first live set is logged (POST /sets), and cleared again if the session
    // becomes blank (DELETE /sets last live row). Once finalized (checked_in
    // or unlocked), the date is locked permanently.
    const { lastInsertRowid } = db.prepare(
      'INSERT INTO sessions (date, week_num, session_dow, plan_id, user_id) VALUES (NULL, ?, ?, ?, ?)'
    ).run(weekNum, sessionDow, planId, userId);
    session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(lastInsertRowid);
  }

  res.json({ session: session ?? null, is_current: isCurrent, is_locked: isLocked });
});

router.post('/:id/unlock', (req, res) => {
  const session = db.prepare('SELECT * FROM sessions WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!session) return res.status(404).json({ error: 'Not found' });
  const sessDate    = session.date ?? req.today;
  const schedRows   = db.prepare('SELECT exercise_id, set_count FROM schedule WHERE plan_id IS ? AND day_of_week = ?')
    .all(session.plan_id ?? null, session.session_dow);
  let expectedSets = 0;
  for (const row of schedRows)
    expectedSets += effectiveSetCount(session.plan_id ?? null, session.session_dow, row.exercise_id, sessDate, row.set_count);
  const doneSets = db.prepare('SELECT COUNT(*) as n FROM logged_sets WHERE session_id = ? AND (skipped = 1 OR reps_done IS NOT NULL)').get(session.id)?.n ?? 0;
  const isDone = session.checked_in === 1 || (expectedSets > 0 && doneSets >= expectedSets);
  if (!isDone) return res.status(400).json({ error: 'Session is not completed' });

  db.transaction(() => {
    if (session.date) {
      const nextDayStr = addDay(session.date);
      // Only this day's exercises: another session completed on the same date
      // (a catch-up day) wrote its own next-day targets, which must survive.
      const delTargets = db.prepare('DELETE FROM set_targets WHERE valid_from = ? AND plan_id IS ? AND exercise_id = ?');
      for (const r of db.prepare('SELECT exercise_id FROM schedule WHERE plan_id IS ? AND day_of_week = ?')
        .all(session.plan_id ?? null, session.session_dow)) {
        delTargets.run(nextDayStr, session.plan_id ?? null, r.exercise_id);
        // Also drop any set the session appended for the next one.
        clearSetCountAt(session.plan_id ?? null, session.session_dow, r.exercise_id, nextDayStr);
      }
    }
    db.prepare('UPDATE sessions SET checked_in = 0, unlocked = 1 WHERE id = ?').run(session.id);
  })();

  res.json({ ok: true });
});

router.post('/:id/skip', (req, res) => {
  const sessionId = req.params.id;
  const session   = db.prepare('SELECT * FROM sessions WHERE id = ? AND user_id = ?').get(sessionId, req.user.id);
  if (!session) return res.status(404).json({ error: 'Not found' });

  const dow    = session.session_dow ?? (() => {
    const d = new Date(session.date + 'T00:00:00');
    return (d.getDay() + 6) % 7;
  })();
  const planId = session.plan_id;

  db.transaction(() => {
    if (planId) {
      const slots = db.prepare(`
        SELECT s.set_count, e.id as exercise_id
        FROM schedule s JOIN exercises e ON e.id = s.exercise_id
        WHERE s.day_of_week = ? AND s.plan_id = ?
      `).all(dow, planId);
      const ins = db.prepare(`
        INSERT OR IGNORE INTO logged_sets (session_id, exercise_id, set_num, reps_done, skipped, weight_used)
        VALUES (?, ?, ?, NULL, 1, NULL)
      `);
      for (const slot of slots) {
        const n = effectiveSetCount(planId, dow, slot.exercise_id, session.date, slot.set_count);
        for (let i = 1; i <= n; i++)
          ins.run(sessionId, slot.exercise_id, i);
      }
    }
    // Stamp today's date if the session is blank (first activity = the skip
    // itself). Don't overwrite an existing date — if the user already logged
    // something earlier in the session, that earlier date stands.
    db.prepare(`UPDATE sessions SET date = ? WHERE id = ? AND date IS NULL`).run(req.today, sessionId);
    db.prepare('UPDATE sessions SET checked_in = 1, unlocked = 0 WHERE id = ?').run(sessionId);
  })();

  res.json({ ok: true });
});

router.get('/:id/sets', (req, res) => {
  const session = db.prepare('SELECT id FROM sessions WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!session) return res.status(404).json({ error: 'Not found' });
  res.json(db.prepare('SELECT * FROM logged_sets WHERE session_id = ?').all(req.params.id));
});

router.post('/:id/sets', (req, res) => {
  const session = db.prepare('SELECT * FROM sessions WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!session) return res.status(404).json({ error: 'Not found' });

  const { exercise_id, set_num, reps_done, skipped = 0, weight_used } = req.body;
  const err = check(req.body, {
    exercise_id: v => isInt(v, 1, Number.MAX_SAFE_INTEGER),
    set_num:     v => isInt(v, ...LIMITS.setNum),
    reps_done:   v => v === null || isInt(v, ...LIMITS.reps),
    weight_used: v => v === null || isNum(v, ...LIMITS.weightKg),
    skipped:     v => v === 0 || v === 1 || typeof v === 'boolean',
  }, ['exercise_id', 'set_num']);
  if (err) return res.status(400).json({ error: err });
  // Only exercises on this session's day can be logged.
  if (!db.prepare('SELECT 1 FROM schedule WHERE plan_id IS ? AND day_of_week = ? AND exercise_id = ?')
        .get(session.plan_id ?? null, session.session_dow, exercise_id))
    return res.status(400).json({ error: 'Exercise is not scheduled for this session' });

  const rowId = db.transaction(() => {
    const existing = db.prepare(
      'SELECT id FROM logged_sets WHERE session_id = ? AND exercise_id = ? AND set_num = ?'
    ).get(session.id, exercise_id, set_num);

    let id;
    if (existing) {
      db.prepare('UPDATE logged_sets SET reps_done = ?, skipped = ?, weight_used = ? WHERE id = ?')
        .run(reps_done ?? null, skipped ? 1 : 0, weight_used ?? null, existing.id);
      id = existing.id;
    } else {
      id = db.prepare(
        'INSERT INTO logged_sets (session_id, exercise_id, set_num, reps_done, skipped, weight_used) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(session.id, exercise_id, set_num, reps_done ?? null, skipped ? 1 : 0, weight_used ?? null).lastInsertRowid;
    }

    // Stamp the session date on the first live log (blank, never-finalized
    // sessions only); the DELETE handler clears it back to NULL if emptied.
    if (session.date == null) {
      db.prepare(`UPDATE sessions SET date = ?
        WHERE id = ? AND date IS NULL AND checked_in = 0 AND unlocked = 0`).run(req.today, session.id);
      session.date = db.prepare('SELECT date FROM sessions WHERE id = ?').get(session.id).date;
    }

    // Re-derive the exercise's next-session targets and the session's
    // completion flag from the new performance data.
    recomputeExercise(session, exercise_id, req.today);
    updateCompletion(session, req.today);
    return id;
  })();

  res.status(201).json({ id: rowId });
});

router.delete('/:id/sets/:exerciseId/:setNum', (req, res) => {
  const session = db.prepare('SELECT * FROM sessions WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!session) return res.status(404).json({ error: 'Not found' });
  const exerciseId = parseInt(req.params.exerciseId, 10);

  db.transaction(() => {
    db.prepare('DELETE FROM logged_sets WHERE session_id = ? AND exercise_id = ? AND set_num = ?')
      .run(session.id, exerciseId, req.params.setNum);

    // If the session is blank again (and never finalized), clear its date.
    const liveCount = db.prepare(
      'SELECT COUNT(*) as n FROM logged_sets WHERE session_id = ? AND (skipped = 1 OR reps_done IS NOT NULL)'
    ).get(session.id).n;
    if (liveCount === 0) {
      db.prepare(`UPDATE sessions SET date = NULL WHERE id = ? AND checked_in = 0 AND unlocked = 0`).run(session.id);
      const r = db.prepare('SELECT date FROM sessions WHERE id = ?').get(session.id);
      session.date = r.date;
    }

    recomputeExercise(session, exerciseId, req.today);
    updateCompletion(session, req.today);
  })();

  res.json({ ok: true });
});

router.get('/history', (req, res) => {
  const { exercise_id } = req.query;
  if (exercise_id) {
    const rows = db.prepare(`
      SELECT s.date,
             SUM(ls.weight_used * ls.reps_done) as volume,
             MAX(ls.weight_used)                as max_weight,
             -- Estimated 1RM (Epley) — mirrors shared/e1rm.js.
             ROUND(MAX(CASE WHEN ls.reps_done = 1 THEN ls.weight_used
                            WHEN ls.reps_done > 1 THEN ls.weight_used * (1 + ls.reps_done / 30.0) END), 1) as e1rm,
             COUNT(*)                           as sets_logged
      FROM logged_sets ls
      JOIN sessions s ON s.id = ls.session_id
      WHERE ls.exercise_id = ? AND s.user_id = ?
        AND ls.skipped = 0 AND ls.weight_used IS NOT NULL AND ls.reps_done IS NOT NULL
      GROUP BY s.date
      ORDER BY s.date ASC
    `).all(exercise_id, req.user.id);
    return res.json(rows);
  }

  const rows = db.prepare(`
    SELECT e.id as exercise_id, e.name, e.muscle_group, e.equipment
    FROM exercises e
    WHERE e.id IN (
      SELECT DISTINCT ls.exercise_id FROM logged_sets ls
      JOIN sessions s ON s.id = ls.session_id
      WHERE s.user_id = ?
    )
    ORDER BY e.muscle_group, e.name
  `).all(req.user.id);
  res.json(rows);
});

// ── Post-workout recap — week-on-week comparison ──────────────────────────────
router.get('/:id/recap', (req, res) => {
  const session = db.prepare('SELECT * FROM sessions WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!session) return res.status(404).json({ error: 'Not found' });
  const planId = session.plan_id ?? null;
  const dow    = session.session_dow;
  const userId = req.user.id;

  const sched = db.prepare(`
    SELECT s.exercise_id, s.position, e.name, e.muscle_group, e.equipment,
           COALESCE(ues.pause_weight, 0) AS pause_weight,
           COALESCE(ues.rep_min, e.rep_min) AS rep_min,
           COALESCE(ues.rep_max, e.rep_max) AS rep_max
    FROM schedule s JOIN exercises e ON e.id = s.exercise_id
    LEFT JOIN user_exercise_settings ues ON ues.exercise_id = e.id AND ues.user_id = ?
    WHERE s.plan_id IS ? AND s.day_of_week = ?
    ORDER BY s.position
  `).all(userId, planId, dow);

  // Comparable prior session: same slot last week, else most recent earlier
  // completed instance of this day, else nothing (baseline).
  let prev = db.prepare(
    'SELECT * FROM sessions WHERE plan_id IS ? AND session_dow = ? AND week_num = ? AND user_id = ? AND checked_in = 1'
  ).get(planId, dow, session.week_num - 1, userId);
  let comparison = 'last_week';
  if (!prev) {
    prev = db.prepare(
      'SELECT * FROM sessions WHERE plan_id IS ? AND session_dow = ? AND week_num < ? AND user_id = ? AND checked_in = 1 AND date IS NOT NULL ORDER BY week_num DESC, id DESC LIMIT 1'
    ).get(planId, dow, session.week_num, userId);
    comparison = prev ? 'earlier' : 'baseline';
  }

  const setsFor = db.prepare(
    'SELECT weight_used AS w, reps_done AS r FROM logged_sets WHERE session_id = ? AND exercise_id = ? AND skipped = 0 AND reps_done IS NOT NULL ORDER BY set_num'
  );
  const agg = (sessId, exId) => {
    const rows = setsFor.all(sessId, exId);
    if (!rows.length) return null;
    let vol = 0, reps = 0, topW = 0, topReps = 0;
    for (const s of rows) {
      const w = s.w ?? 0;
      vol += w * s.r; reps += s.r;
      // Top set = heaviest weight, and the reps from THAT set (ties → most reps).
      // Keeps top_weight × top_reps a set that was actually performed rather than
      // stitching the max weight to the max reps from a different, lighter set.
      if (w > topW || (w === topW && s.r > topReps)) { topW = w; topReps = s.r; }
    }
    return { topW, topReps, vol, reps, sets: rows.map(s => ({ weight: s.w, reps: s.r })) };
  };
  const bestBefore = (col, exId) => db.prepare(
    `SELECT MAX(ls.${col}) AS m FROM logged_sets ls JOIN sessions s ON s.id = ls.session_id
     WHERE ls.exercise_id = ? AND s.user_id = ? AND ls.skipped = 0 AND s.id <> ?`
  ).get(exId, userId, session.id).m;

  // How did every logged set do against the target it was given? Mirrors the
  // workout card's per-set glyph: the target in effect for THIS session (bounded
  // by its date, like GET /today), re-scaled for any weight deviation. Returns
  // whether every set missed (all ▼) and whether every set met-or-beat (no ▼).
  // A set with no target, or an out-of-band weight (glyph suppressed on the
  // card), is indeterminate — neither — so both flags go false and the
  // target-aware ceiling/floor never fire on ambiguous data.
  const loggedSetsFor = db.prepare(
    'SELECT set_num, weight_used AS w, reps_done AS r FROM logged_sets WHERE session_id = ? AND exercise_id = ? AND skipped = 0 AND reps_done IS NOT NULL'
  );
  const targetForSet = db.prepare(`
    SELECT weight, reps FROM set_targets
    WHERE exercise_id = ? AND set_num = ? AND plan_id IS ?
      AND (? IS NULL OR valid_from <= ?)
    ORDER BY is_suggestion ASC, valid_from DESC LIMIT 1
  `);
  const targetOutcome = (exId, repMin, repMax) => {
    const rows = loggedSetsFor.all(session.id, exId);
    if (!rows.length) return { allMissed: false, allMet: false };
    let allMissed = true, allMet = true;
    for (const s of rows) {
      const tgt = targetForSet.get(exId, s.set_num, planId, session.date, session.date);
      if (!tgt) return { allMissed: false, allMet: false };
      const adj = weightAdjustedTarget(tgt, s.w, { repMin, repMax });
      if (!adj.inBand) return { allMissed: false, allMet: false };
      if (setPerformance(adj.reps, s.r) === 'down') allMet = false;
      else allMissed = false;
    }
    return { allMissed, allMet };
  };

  const exercises = [];
  let thisVol = 0, prevVol = 0, repsAdded = 0;
  for (const sc of sched) {
    const t = agg(session.id, sc.exercise_id);
    if (!t) continue; // not trained this session
    // Only true bodyweight is reps-only here. A paused exercise (capped or the
    // legacy freeze) still has a weight axis and shows a weight column on the
    // card, so the recap treats it as weighted too — keeping the recap's
    // verdict/display consistent with the card's per-set glyphs.
    const repsOnly = sc.equipment === 'bodyweight';
    const p = prev ? agg(prev.id, sc.exercise_id) : null;
    const rawVerdict = liftVerdict(t, p, { isBodyweight: repsOnly });
    // Only 'up'/'down' are target-adjusted; skip the per-set query work otherwise.
    // Ceiling: missed every target → 'up' caps to 'held'.
    // Floor:   met every target    → 'down' floors to 'held'.
    let verdict = rawVerdict;
    if (rawVerdict === 'up' || rawVerdict === 'down') {
      const { allMissed, allMet } = targetOutcome(sc.exercise_id, sc.rep_min, sc.rep_max);
      verdict = floorVerdictToTargets(capVerdictToTargets(rawVerdict, allMissed), allMet);
    }
    const tempo = exerciseTempo(planId, sc.exercise_id, userId, session.id, session.date ?? req.today, repsOnly);

    let pr = null;
    if (repsOnly) {
      const m = bestBefore('reps_done', sc.exercise_id);
      if (m != null && t.topReps > m) pr = 'reps';
    } else {
      const m = bestBefore('weight_used', sc.exercise_id);
      if (m != null && t.topW > m) pr = 'weight';
    }

    thisVol += t.vol;
    if (p) { prevVol += p.vol; repsAdded += (t.reps - p.reps); }

    exercises.push({
      exercise_id: sc.exercise_id, name: sc.name, muscle_group: sc.muscle_group,
      is_bodyweight: repsOnly, verdict, tempo, pr,
      display: liftDisplay(t.sets, p ? p.sets : null, { isBodyweight: repsOnly }),
      this: { top_weight: t.topW, top_reps: t.topReps, volume: Math.round(t.vol), sets: t.sets },
      prev: p ? { top_weight: p.topW, top_reps: p.topReps, volume: Math.round(p.vol) } : null,
    });
  }

  const counts = summarizeVerdicts(exercises.map(e => e.verdict));
  // One-decimal precision so the client can keep the true sign of a sub-1%
  // change (a +0.4% session shouldn't round to a flat "0%").
  const volDeltaPct = (comparison !== 'baseline' && prevVol > 0)
    ? Math.round((thisVol - prevVol) / prevVol * 1000) / 10 : null;

  let biggest = null;
  for (const e of exercises) {
    if (!e.prev) continue;
    const gain = e.this.volume - e.prev.volume;
    if (gain > 0 && (!biggest || gain > biggest.gain)) biggest = { name: e.name, gain };
  }

  // Volume trend across the last few completed instances of this slot (oldest→newest).
  const trend = db.prepare(`
    SELECT s.week_num AS week, SUM(ls.weight_used * ls.reps_done) AS vol
    FROM sessions s JOIN logged_sets ls ON ls.session_id = s.id
    WHERE s.plan_id IS ? AND s.session_dow = ? AND s.user_id = ? AND s.checked_in = 1
      AND ls.skipped = 0 AND ls.weight_used IS NOT NULL AND ls.reps_done IS NOT NULL
      AND s.week_num <= ?
    GROUP BY s.id ORDER BY s.week_num DESC LIMIT 6
  `).all(planId, dow, userId, session.week_num).reverse().map(r => ({ week: r.week, vol: Math.round(r.vol) }));

  res.json({
    week_num: session.week_num, session_dow: dow,
    comparison, compared_week: prev ? prev.week_num : null,
    lifts_up: counts.up, lifts_comparable: counts.comparable, counts,
    volume: { this: Math.round(thisVol), prev: Math.round(prevVol), delta_pct: volDeltaPct },
    reps_added: repsAdded, biggest_jump: biggest, trend,
    exercises,
  });
});

export default router;
