import { useState, useEffect } from 'react';
import { api } from '../api/index.js';
import { useAuth } from '../auth.jsx';
import { Link } from 'react-router-dom';
import { GlyphPicker, field } from '../ui.jsx';
import { DataTools } from '../components/DataTools.jsx';

const label = {
  display: 'block', fontSize: '0.78rem', color: 'var(--muted)', marginBottom: '0.4rem',
  fontWeight: '600', textTransform: 'uppercase', letterSpacing: '0.06em',
};

export default function ProfilePage() {
  const { user, setUser } = useAuth();
  const [name,      setName]      = useState(user?.name  ?? '');
  const [glyph,     setGlyph]     = useState(user?.glyph ?? '🏋️');
  const [curPw,     setCurPw]     = useState('');
  const [newPw,     setNewPw]     = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [saving,    setSaving]    = useState(false);
  const [error,     setError]     = useState('');
  const [success,   setSuccess]   = useState('');

  async function handleSave(e) {
    e.preventDefault();
    setError(''); setSuccess('');
    if (newPw && newPw !== confirmPw) { setError('New passwords do not match'); return; }
    if (newPw && newPw.length < 8)   { setError('New password must be at least 8 characters'); return; }

    const body = {};
    if (name.trim() !== user.name) body.name  = name.trim();
    if (glyph !== user.glyph)      body.glyph = glyph;
    if (newPw) { body.current_password = curPw; body.new_password = newPw; }

    if (!Object.keys(body).length) { setSuccess('Nothing to update.'); return; }

    setSaving(true);
    try {
      const updated = await api.updateProfile(body);
      setUser(updated);
      setSuccess('Profile updated.');
      setCurPw(''); setNewPw(''); setConfirmPw('');
    } catch (err) {
      const msg = err.message ?? '';
      setError(msg.includes('401') ? 'Incorrect current password'
             : msg.includes('400') ? 'Please check your inputs'
             : 'Something went wrong — try again');
    } finally {
      setSaving(false);
    }
  }

  async function handleLogout() {
    await api.logout();
    // Drop cached API responses so the next account on this device can't see them offline.
    try { await caches?.delete('ft-api'); } catch { /* no Cache API */ }
    setUser(null);
  }

  const sectionTitle = { margin: '2rem 0 0.75rem', fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.1em', color: 'var(--muted)' };
  const rowBtn = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: '48px', padding: '0 14px', boxSizing: 'border-box', width: '100%', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '12px', color: 'var(--text)', fontSize: '0.92rem', fontWeight: 500, textDecoration: 'none', cursor: 'pointer' };

  return (
    <div style={{ maxWidth: '560px' }}>
      <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 800, letterSpacing: '-0.02em', color: 'var(--text)' }}>Profile</h1>
      <p style={{ margin: '0 0 1.5rem', fontSize: '0.85rem', color: 'var(--dim)' }}>
        @{user?.username}
      </p>

      <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', maxWidth: '420px' }}>

        {/* Avatar */}
        <div>
          <span style={label}>Avatar</span>
          <GlyphPicker value={glyph} onChange={setGlyph} />
        </div>

        {/* Display name */}
        <div>
          <label style={label}>Display name</label>
          <input value={name} onChange={e => setName(e.target.value)} style={field} required />
        </div>

        {/* Password change */}
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--dim)', fontWeight: '600', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Change password</p>
          <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--muted)' }}>Leave blank to keep your current password.</p>
          <div>
            <label style={label}>Current password</label>
            <input type="password" value={curPw} onChange={e => setCurPw(e.target.value)} autoComplete="current-password" style={field} />
          </div>
          <div>
            <label style={label}>New password</label>
            <input type="password" value={newPw} onChange={e => setNewPw(e.target.value)} autoComplete="new-password" style={field} />
          </div>
          <div>
            <label style={label}>Confirm new password</label>
            <input type="password" value={confirmPw} onChange={e => setConfirmPw(e.target.value)} autoComplete="new-password" style={field} />
          </div>
        </div>

        {error && (
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--danger)', background: '#2a1010', border: '1px solid #4a1a1a', borderRadius: '6px', padding: '0.5rem 0.75rem' }}>{error}</p>
        )}
        {success && (
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--success)', background: '#0e2a0e', border: '1px solid #1a4a1a', borderRadius: '6px', padding: '0.5rem 0.75rem' }}>{success}</p>
        )}

        <button type="submit" disabled={saving} style={{
          padding: '0.95rem', minHeight: '48px',
          background: 'var(--btn)', color: 'var(--btn-text)',
          border: 'none', borderRadius: '8px', fontWeight: '700', fontSize: '1rem',
          cursor: saving ? 'default' : 'pointer', opacity: saving ? 0.6 : 1,
        }}>
          {saving ? 'Saving…' : 'Save changes'}
        </button>
      </form>

      <h2 style={sectionTitle}>Your data</h2>
      <DataTools />

      <h2 style={sectionTitle}>Account</h2>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <Link to="/setup" style={rowBtn}>
          <span>Equipment &amp; custom exercises</span><span aria-hidden="true" style={{ color: 'var(--dim)' }}>›</span>
        </Link>
        <button type="button" onClick={handleLogout} style={{ ...rowBtn, color: 'var(--danger)' }}>
          Log out
        </button>
      </div>
      <ScreenInfo />
    </div>
  );
}

// TEMPORARY diagnostic: the viewport the app actually gets (home-screen web
// apps on iOS differ from Safari). Remove once the foldable layout is settled.
function ScreenInfo() {
  const read = () => {
    const cs = getComputedStyle(document.documentElement);
    const inset = k => parseFloat(cs.getPropertyValue(k)) || 0;
    return { w: window.innerWidth, h: window.innerHeight, t: inset('--sa-t'), r: inset('--sa-r'), b: inset('--sa-b'), l: inset('--sa-l'),
      app: window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true };
  };
  const [s, setS] = useState(read);
  useEffect(() => {
    const on = () => setS(read());
    window.addEventListener('resize', on);
    window.addEventListener('orientationchange', on);
    return () => { window.removeEventListener('resize', on); window.removeEventListener('orientationchange', on); };
  }, []);
  return (
    <p style={{ margin: '1.5rem 0 0', fontSize: '0.75rem', color: 'var(--dim)', fontVariantNumeric: 'tabular-nums' }}>
      Screen {s.w} × {s.h} · {s.app ? 'web app' : 'browser'} · edges T{s.t} R{s.r} B{s.b} L{s.l}
    </p>
  );
}
