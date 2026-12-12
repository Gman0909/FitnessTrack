# FitnessTrack — Claude context

Progressive overload fitness tracker. Node.js + Express backend, SQLite via `better-sqlite3`, React 18 + Vite frontend. Single-user capable, multi-user ready.

## Stack

- **Backend**: Node.js, Express (port 3001)
- **Frontend**: React 18, Vite, react-router-dom (dev: port 5173, proxies `/api` → 3001)
- **Database**: SQLite — `fitness.db` in project root (configurable via `DATABASE_PATH` env)
- **Shared logic**: `shared/algorithm.js` — pure functions, no DB deps, imported by both server and client

## Key commands

```bash
# First-time setup
npm run install:all    # installs both server + client deps
npm run setup          # creates fitness.db + seeds exercise library

# Tests (unit + API integration against an in-memory DB)
npm test

# Development (two terminals)
npm run dev            # API server on :3001
cd client && npm run dev   # Vite on :5173 with HMR

# Production
cd client && npm run build && cd ..
npm start              # serves API + built client on :3001
```

## Project structure

```
shared/
  algorithm.js               # double-progression logic — edit here for algorithm changes
  slotDone.js                # shared slot-completion predicate
  e1rm.js                    # estimated 1RM (Epley) — mirrored in SQL by GET /sessions/history
  deload.js                  # deload-suggestion rule over per-lift tempo
server/
  db.js                      # baseline schema + legacy column migrations (run directly to re-migrate)
  migrations.js              # versioned migrations (PRAGMA user_version) — add new schema changes here
  backup.js                  # VACUUM INTO snapshots in backups/ (before migrations, updates, restores)
  dataTransfer.js            # full per-account JSON export / restore
  localDate.js               # req.today from the client's X-Local-Date header (±1 day of UTC)
  validate.js                # small request-validation helpers
  seed.js                    # exercise library seed data (~75 exercises) + sample plan
  app.js                     # Express app + route mounting + error handler (imported by tests)
  index.js                   # entry point: seed + listen
  middleware/auth.js          # JWT cookie middleware + requireAdmin
  test/                      # API integration tests (node:test) — harness.js boots the app on :memory:
  routes/
    auth.js                  # register, login, logout, /me
    exercises.js             # exercise CRUD (incl. rep_min/rep_max) + equipment filter
    schedule.js              # schedule slots + GET /today (per-set targets for a day)
    plans.js                 # workout plans CRUD, plan days, plan schedule, calendar
    sessions.js              # session access, set logging (auto-runs progression), unlock, history
    stats.js                 # aggregate stats, CSV + full JSON export, restore, deload, data reset
    admin.js                 # admin-only: in-app update (backs up first), registration setting
client/src/
  api/index.js               # all fetch wrappers — add new endpoints here first; also the set-logging outbox
  syncQueue.js               # durable outbox: queued set logs, retry/backoff, overlay (unit-tested)
  App.jsx                    # shell (sidebar ≥900px, bottom tab bar below), auth gate, routing
  auth.jsx                   # AuthProvider + useAuth hook
  units.js                   # kg/lbs unit context
  progressionHint.js         # pure computeProgressionHint() — overload hint text/colour (unit-tested)
  components/
    ExerciseEditModal.jsx    # shared editor: name, muscle group, equipment, increment, rep range, set count
    DataTools.jsx            # CSV exports, full backup / restore, data reset (shown on ProfilePage)
    today/                   # TodayPage pieces: SetRow, ExerciseCard, SessionSidePanel, ExerciseHistory, DayPickerPanel, modals, helpers
  pages/
    TodayPage.jsx            # main workout logging screen (state + orchestration)
    PlansPage.jsx            # plan list
    PlanDetailPage.jsx       # plan schedule editor + calendar (per-row exercise edit)
    SchedulePage.jsx         # exercise search + add-to-plan UI
    StatsPage.jsx            # stat tiles + chart cards (weekly volume, muscle groups, per-exercise progression)
    ProfilePage.jsx          # profile, password, Your data (DataTools), Setup link, log out
    AuthPage.jsx             # register / login (redirects new users to /setup)
    stubs.jsx                # SetupPage (equipment + custom exercises) + in-app updater
```

## Database schema (key tables)

- `users` — accounts with hashed passwords; `is_admin` (the first account). JWT secret and `registration_open` live in `config`
- `exercises` — exercise library; `muscle_group`, `equipment`, `default_increment`, `rep_min`/`rep_max` (per-exercise rep range), `is_custom`, `owner_user_id` (NULL = shared library / legacy shared custom; set = private custom exercise)
- `user_equipment` — per-user equipment list `(user_id, equipment)`
- `workout_plans` — named plans per user; `is_active` (one active at a time), `week_count`, `started_at`
- `plan_days` — which days of week (0=Mon…6=Sun) belong to a plan
- `schedule` — exercises per plan per day; `set_count` (a live mirror of the latest `set_counts` value), `position` for ordering
- `set_counts` — date-versioned set count per `(plan_id, day_of_week, exercise_id)`; append-only, `valid_from`. The effective count for a session is the latest row valid as of the session's date. A manual +/− set records `valid_from = today`; an algorithm-appended set records `valid_from = session.date + 1`. Resolve via `effectiveSetCount()` in `server/setCounts.js` — never read `schedule.set_count` directly for a session
- `set_targets` — target weight + reps per exercise per set; `valid_from` date + `plan_id`; the algorithm writes a new row per completed exercise. `is_suggestion` is a legacy flag (no longer written)
- `sessions` — identified by `(plan_id, week_num, session_dow, user_id)` UNIQUE; `checked_in` (= "complete"), `unlocked` flags
- `logged_sets` — actual logged weight/reps per set; `skipped` flag; `reps_done` NULL when skipped

## Important conventions

- `day_of_week` is **0=Monday … 6=Sunday** throughout (not JS convention where 0=Sunday)
- Logging a set re-runs progression for that exercise: the server writes the next-session `set_targets` rows with `valid_from = session.date + 1 day`
- `set_targets` and `set_counts` are append-only — never update, always insert a new row
- Set-count changes propagate forward only: a completed session always resolves to the count it had, never one added later
- Sessions are position-based (week_num, session_dow), not date-based
- `slotDone(s)` — the key predicate used in `sessions.js` and `plans.js`: `s && !s.unlocked && s.checked_in === 1`. **All callers must use identical logic** (the plan list's `completed_days` SQL is `checked_in = 1 AND unlocked = 0`) or the current-slot calculation diverges.
- **"Today" is the user's local date**: never use `date('now')` / `toISOString()` in request handlers — use `req.today` (set by `localDate` middleware from the client's `X-Local-Date`). The client uses `localDateStr()` from `api/index.js`.
- **Schema changes** go in `server/migrations.js` as a new versioned entry (never edit a shipped one). Pending migrations trigger an automatic snapshot first.
- **Set logging goes through the outbox** (`api.queueLogSet` / `api.queueUnlogSet`), never a direct POST: it survives offline gaps and reloads. Anything that must see the final set server-side (recap, calendar refresh) waits on `outbox.whenIdle()`.
- **Responsive layout** lives in CSS classes in `client/index.html` (inline styles can't hold media queries): `.ft-sidebar` / `.ft-bottomnav` / `.ft-desktop-only` / `.ft-phone-only` switch at the "wide" query — `(min-width: 900px), (min-width: 840px) and (min-height: 500px)` — repeated in each block and in `SessionSidePanel.jsx` (`WIDE`), so change them together; when wide, `.ft-today-grid` adds the workout side panel; wide but under 1200px the sidebar is an icon rail (`.ft-side-label` hidden) so all three columns fit an opened foldable in landscape (Safari 951px, home-screen web app 867×669) while ordinary phones turned sideways (~850×390) keep the phone layout; `.ft-setgrid` sizes set-row columns. The viewport is `viewport-fit=cover` (an iOS home-screen web app otherwise loses the notch/status strips in landscape and drops below 900px), so shell padding adds the safe-area insets (`--sa-t/r/b/l` in `index.html`) — anything new pinned to a screen edge must do the same.
- **Access control**: admin-only routes use `requireAdmin`; exercise visibility is `owner_user_id IS NULL OR owner_user_id = user`; only the owner (or the admin, for shared rows) may change an exercise's name/muscle group/equipment.

## Algorithm (shared/algorithm.js)

**Dynamic double progression** — purely performance-based, no subjective check-ins.

`nextExerciseTargets(setData, { repMin, repMax, increment, equipment, pauseWeight, weightCapKg, tempo })` — takes all sets for one exercise, returns next per-set targets. Each `setData` element may also carry `priorFloorMiss` (set was already sub-floor last session). It is **pure**; all history-derived signals are computed by the caller (`recomputeExercise`).

Each set is its own progression track, comparing the user's actual logged reps to the target they were given:

| Condition | Next target |
|-----------|-------------|
| `actual ≥ repMax` | weight + increment, reps → `repMin` |
| `target ≤ actual < repMax` | reps → `min(repMax, actual + step)`, weight unchanged (`step` = 2 under `fast` tempo, else 1) |
| `repMin ≤ actual < target` | hold: same weight, reps → `actual` (the logged reps — must be beaten before the target advances) |
| `actual < repMin` | ease off by exactly `default_increment` (no tempo scaling / cap / rounding) **only on the 2nd consecutive** sub-floor session (`priorFloorMiss`); a single bad day holds the weight, reps → `repMin` |
| skipped / unlogged | unchanged |

- Per-set independence gives the "dynamic" pattern, but a **descending-weight clamp** keeps the profile coherent: no set is prescribed heavier than the set before it. A set that earns a bump an earlier (lighter) set hasn't yet parks at `repMax` and waits — the limiting set gates the load increase.
- `increment` is the exercise's `default_increment` **scaled by the tempo factor** (fast ×1.5, slow ×0.5), then capped at 10% of working weight; weights round to 0.5 kg.
- Rep range `[repMin, repMax]` is per exercise (`exercises.rep_min/rep_max`), overridable per user via `user_exercise_settings`.
- **Adaptive tempo** (`opts.tempo`, computed in `recomputeExercise` from the last two completed sessions' volume ratio `logged/target`): two straight beats → `fast` (climb +2, larger increment); two straight shortfalls → `slow` (micro-increment); else `normal`. Bodyweight is always `normal`. Purely objective — no subjective input.
- **Bodyweight**: reps-only axis; reps climb toward `repMax` and hold there — a set short of its target holds at its logged reps (same rule as weighted). When every set reaches `repMax`, `recomputeExercise` adds a set (cap 6).
- **Pause weight increases (weight cap)** — `user_exercise_settings.pause_weight=1` + `pause_cap_kg` (the heaviest set when paused). Weighted progression runs normally but the per-set weight bump is clamped to the cap (`weightCapKg`); a set pinned at the cap holds at `repMax` instead of resetting reps. `recomputeExercise` adds a set only when every set is pinned at the cap *and* the rep ceiling. A legacy paused row with `pause_cap_kg` NULL keeps the old reps-only freeze (bodyweight stays reps-only too). Activation never rewrites existing per-set weights.
- `setPerformance(targetReps, actualReps)` → `'up' | 'met' | 'down'` for the UI's per-set glyph, compared against the *shown* (weight-adjusted) target: hitting it exactly is `=`. The algorithm climbs on met/up, holds on down. SetRow also forces ▲ for a heavier weight at ≥ the target's reps (the rep-floor clamp case).
- **Weight-deviation re-targeting** — `weightAdjustedTarget(target, actualWeight, {repMin,repMax})`. When the logged/entered weight differs from the target's, the rep target is re-scaled to preserve volume (`targetReps × targetWeight / actualWeight`, rounded *toward* `targetReps` — down when heavier, up when lighter — so the same reps at a heavier weight always beat it; weights within `WEIGHT_EPS` 0.05 kg count as equal to absorb lbs↔kg noise; clamped to the rep range). Within a ±15% band (`WEIGHT_BAND`) this adjusted target drives the hold-vs-climb decision and the UI glyph; beyond it `{inBand:false}` — the client shows `?` and suppresses the glyph, and progression climbs target-free from the logged performance. The client (`TodayPage` `SetRow`) re-evaluates on weight-cell blur.

## Session lifecycle

1. User navigates to a slot (week_num, session_dow) via the TodayPage calendar.
2. Slot endpoint (`GET /sessions/slot`) finds or creates the session; returns `is_current` + `is_locked`.
3. User logs sets via SetRow components → `POST /sessions/:id/sets` (upserts). `DELETE` un-logs.
4. **On every set change** the server runs `recomputeExercise`: when an exercise's sets are all logged/skipped it writes the next session's `set_targets`; when no longer complete it deletes them. `updateCompletion` sets `checked_in` when the whole day's schedule is logged/skipped. No modal, no check-in.
5. The client derives `allDone` from set statuses; a completion effect refreshes the calendar and may surface the end-of-plan modal.
6. **Unlock**: a completed session can be unlocked (`POST /sessions/:id/unlock`) — deletes the next-day targets, sets `unlocked=1, checked_in=0`. It re-becomes "current". Re-logging re-runs progression.

## Known subtleties

- `recomputeExercise` and `updateCompletion` run inside the `POST/DELETE /sessions/:id/sets` transaction — set logging and target recomputation commit atomically.
- The progressive-overload hint (target vs last logged performance) shows only on *in-progress* exercise cards; per-set ▲/=/▼ glyphs show actual vs target on logged sets.
- New exercises start with an empty weight and reps at `rep_min` — there is no starting-weight prompt; the algorithm bootstraps from the first logged session.
- Old `is_suggestion` rows in `set_targets` are still sorted (`ORDER BY is_suggestion ASC`) but nothing writes them anymore.
- In-app update (`POST /admin/update`, admin only) snapshots the DB, runs `git fetch && git reset --hard origin/HEAD && npm install && npm run build`, then `process.exit(1)` to trigger a systemd restart.
- The service worker (`client/public/sw.js`) only registers on HTTPS or localhost; over plain-http LAN access the app works as before (the outbox still protects set logging).
