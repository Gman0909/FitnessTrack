import { useState, useEffect } from 'react';
import { Routes, Route, NavLink, useLocation } from 'react-router-dom';
import TodayPage      from './pages/TodayPage.jsx';
import PlansPage      from './pages/PlansPage.jsx';
import PlanDetailPage from './pages/PlanDetailPage.jsx';
import AuthPage       from './pages/AuthPage.jsx';
import ProfilePage    from './pages/ProfilePage.jsx';
import { SetupPage }  from './pages/stubs.jsx';
import { StatsPage }  from './pages/StatsPage.jsx';
import { UnitContext, useUnitProvider } from './units.js';
import { AuthProvider, useAuth } from './auth.jsx';
import { outbox } from './api/index.js';
import { BarbellLogo, NavIcon } from './ui.jsx';

// ── Navigation ────────────────────────────────────────────────────────────────
// Phones get a bottom tab bar (thumb reach); from 900px a left sidebar. Both
// render always — CSS (.ft-bottomnav / .ft-sidebar in index.html) shows one.

const TABS = [
  { to: '/',         end: true, icon: 'workout', label: 'Workout' },
  { to: '/schedule',            icon: 'plans',   label: 'Plans'   },
  { to: '/stats',               icon: 'stats',   label: 'Stats'   },
  { to: '/profile',             icon: 'profile', label: 'Profile' },
];

const bottomLinkStyle = ({ isActive }) => ({
  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '3px',
  minHeight: '56px', textDecoration: 'none', fontSize: '0.7rem',
  fontWeight: isActive ? '600' : '500',
  color: isActive ? 'var(--accent)' : 'var(--dim)',
});

const sideLinkStyle = ({ isActive }) => ({
  display: 'flex', alignItems: 'center', gap: '12px', height: '44px', padding: '0 12px',
  borderRadius: '10px', textDecoration: 'none', fontSize: '0.9rem',
  fontWeight: isActive ? '600' : '500',
  background: isActive ? 'var(--surface3)' : 'transparent',
  color: isActive ? 'var(--text)' : 'var(--muted)',
});

// ── Sync status ───────────────────────────────────────────────────────────────
// Logged sets waiting to reach the server. `compact` is the floating phone
// pill (only while something is pending); the sidebar variant always shows.

function useSyncState() {
  const [q, setQ] = useState(outbox.state());
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => outbox.subscribe(setQ), []);
  useEffect(() => {
    const up = () => setOnline(true), down = () => setOnline(false);
    window.addEventListener('online', up); window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);
  const n = q.pending === 1 ? '1 set' : `${q.pending} sets`;
  const offline = !online || q.waiting;
  return { pending: q.pending, offline, text: !q.pending ? 'All sets synced' : offline ? `${n} waiting to sync` : `Saving ${n}…` };
}

function SyncPill() {
  const { pending, offline, text } = useSyncState();
  if (!pending) return null;
  const color = offline ? 'var(--accent)' : 'var(--muted)';
  return (
    <div role="status" className="ft-phone-only"
      title={offline ? 'Saved on this device — will sync when the connection is back' : 'Saving to the server'}
      style={{ position: 'fixed', left: '50%', transform: 'translateX(-50%)', bottom: 'calc(80px + env(safe-area-inset-bottom))', zIndex: 40,
        display: 'inline-flex', alignItems: 'center', gap: '0.45rem', padding: '0.4rem 0.8rem', borderRadius: '999px',
        background: 'var(--surface2)', border: '1px solid var(--border)', fontSize: '0.75rem', color, whiteSpace: 'nowrap' }}>
      <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: color }} />
      {text}
    </div>
  );
}

function SidebarUser({ user }) {
  const { pending, offline, text } = useSyncState();
  const color = !pending ? 'var(--success)' : offline ? 'var(--accent)' : 'var(--muted)';
  return (
    <NavLink to="/profile" title={`${user.name} — ${text}`} style={{ marginTop: 'auto', display: 'flex', alignItems: 'center', gap: '10px', padding: '10px', borderRadius: '12px', background: 'var(--surface)', textDecoration: 'none', color: 'var(--text)' }}>
      <span style={{ width: '34px', height: '34px', borderRadius: '50%', background: 'var(--surface3)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.1rem', flexShrink: 0 }}>{user.glyph}</span>
      <span className="ft-side-label" style={{ minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: '0.88rem', fontWeight: '600', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user.name}</span>
        <span role="status" style={{ display: 'block', fontSize: '0.75rem', color }}>{text}</span>
      </span>
    </NavLink>
  );
}

// ── App shell ─────────────────────────────────────────────────────────────────

function AppShell() {
  const unitCtx           = useUnitProvider();
  const { user }          = useAuth();
  const { pathname }      = useLocation();

  if (user === undefined) return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg)' }}>
      <p style={{ color: 'var(--muted)' }}>Loading…</p>
    </div>
  );

  if (!user) return <AuthPage />;

  // The workout and stats screens use the extra width; forms and lists stay narrow.
  const wide = pathname === '/' || pathname === '/stats';

  return (
    <UnitContext.Provider value={unitCtx}>

      <aside className="ft-sidebar" aria-label="Main"
        style={{ position: 'fixed', top: 0, bottom: 0, left: 0, flexDirection: 'column', gap: '4px', background: 'var(--nav-bg)', borderRight: '1px solid var(--border)', zIndex: 30 }}>
        {/* Width and label visibility come from CSS: full at ≥1200px, an icon rail below. */}
        <div className="ft-side-brand" style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '0 10px 22px' }}>
          <BarbellLogo size={24} />
          <span className="ft-side-label" style={{ fontWeight: '800', fontSize: '1rem', letterSpacing: '-0.01em' }}>FitnessTrack</span>
        </div>
        {TABS.map(t => (
          <NavLink key={t.to} to={t.to} end={t.end} style={sideLinkStyle} title={t.label} aria-label={t.label}>
            {({ isActive }) => <><span style={{ display: 'flex', color: isActive ? 'var(--accent)' : 'inherit' }}><NavIcon name={t.icon} /></span><span className="ft-side-label">{t.label}</span></>}
          </NavLink>
        ))}
        <NavLink to="/setup" style={sideLinkStyle} title="Setup" aria-label="Setup"><NavIcon name="setup" /><span className="ft-side-label">Setup</span></NavLink>
        <SidebarUser user={user} />
      </aside>

      <div className="ft-shell">
        <main className="ft-main" style={{ maxWidth: wide ? '1120px' : '720px' }}>
          <Routes>
            <Route path="/"             element={<TodayPage />} />
            <Route path="/schedule"     element={<PlansPage />} />
            <Route path="/schedule/:id" element={<PlanDetailPage />} />
            <Route path="/stats"        element={<StatsPage />} />
            <Route path="/profile"      element={<ProfilePage />} />
            <Route path="/setup"        element={<SetupPage />} />
          </Routes>
        </main>
      </div>

      <SyncPill />
      <nav className="ft-bottomnav" aria-label="Main"
        style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 30, gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
          background: 'var(--nav-bg)', borderTop: '1px solid var(--border)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
        {TABS.map(t => (
          <NavLink key={t.to} to={t.to} end={t.end} style={bottomLinkStyle}>
            <NavIcon name={t.icon} />{t.label}
          </NavLink>
        ))}
      </nav>
    </UnitContext.Provider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}
