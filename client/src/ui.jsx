// Shared UI primitives used across pages. Lives outside App.jsx so leaf pages
// (e.g. AuthPage) can pull the logo without importing App.jsx back — which
// previously formed an App ↔ AuthPage import cycle.

// ── Barbell logo ──────────────────────────────────────────────────────────────

export function BarbellLogo({ size = 24 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect x="1"  y="7"   width="3"  height="10" rx="1.5" fill="#f0a030"/>
      <rect x="4"  y="9.5" width="2"  height="5"  rx="0.75" fill="#f0a030"/>
      <rect x="6"  y="11"  width="12" height="2"  rx="1"   fill="#f0a030"/>
      <rect x="18" y="9.5" width="2"  height="5"  rx="0.75" fill="#f0a030"/>
      <rect x="20" y="7"   width="3"  height="10" rx="1.5" fill="#f0a030"/>
    </svg>
  );
}

// ── Avatar glyph picker ───────────────────────────────────────────────────────

const GLYPHS = [
  '🏋️','🤸','🧘','🚴','🏃','💪','🥊','🏊',
  '🧗','🎯','🏆','🌟','🔥','⚡','💎','🦁',
  '🐯','🦊','🦅','🐺','🌙','☀️','🌊','🌿',
];

export function GlyphPicker({ value, onChange }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '8px' }}>
      {GLYPHS.map(g => (
        <button key={g} type="button" onClick={() => onChange(g)} style={{
          aspectRatio: '1 / 1',
          minHeight: '44px',
          border: `2px solid ${value === g ? 'var(--text)' : 'var(--border)'}`,
          borderRadius: '8px',
          background: value === g ? 'var(--surface3)' : 'var(--surface2)',
          fontSize: '1.4rem', cursor: 'pointer', lineHeight: 1,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          transition: 'border-color 0.1s, background 0.1s',
        }}>{g}</button>
      ))}
    </div>
  );
}

// ── Shared form input style ───────────────────────────────────────────────────

export const field = {
  padding: '0.75rem 0.85rem',
  minHeight: '46px',
  border: '1px solid var(--border)',
  borderRadius: '8px',
  background: 'var(--input-bg)',
  color: 'var(--text)',
  fontSize: '16px',
  width: '100%',
  boxSizing: 'border-box',
};

// ── Navigation icons (stroke SVG, inherit currentColor) ──────────────────────

const navSvg = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };

export function NavIcon({ name }) {
  if (name === 'workout') return (
    <svg {...navSvg}><path d="M2 12h2M20 12h2M6.5 7v10M17.5 7v10M6.5 12h11" /><rect x="4" y="9" width="2.5" height="6" rx="1" /><rect x="17.5" y="9" width="2.5" height="6" rx="1" /></svg>
  );
  if (name === 'plans') return (
    <svg {...navSvg}><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M8 9h8M8 13h8M8 17h5" /></svg>
  );
  if (name === 'stats') return (
    <svg {...navSvg}><path d="M5 20v-8M12 20V5M19 20v-9" /></svg>
  );
  if (name === 'profile') return (
    <svg {...navSvg}><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>
  );
  if (name === 'setup') return (
    <svg {...navSvg}><circle cx="12" cy="12" r="3" /><path d="M19.4 13.5a7.6 7.6 0 000-3l2-1.6-2-3.4-2.4 1a7.5 7.5 0 00-2.6-1.5L14 2.5h-4l-.4 2.5a7.5 7.5 0 00-2.6 1.5l-2.4-1-2 3.4 2 1.6a7.6 7.6 0 000 3l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 002.6 1.5l.4 2.5h4l.4-2.5a7.5 7.5 0 002.6-1.5l2.4 1 2-3.4z" /></svg>
  );
  return null;
}
