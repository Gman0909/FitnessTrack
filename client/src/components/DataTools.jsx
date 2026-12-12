import { useState } from 'react';
import { api } from '../api/index.js';

// ── Your data: CSV exports, full backup / restore, reset ──────────────────────
// Lives on the Profile page (moved off Stats so Stats is only about training).

// ── Reset modal ───────────────────────────────────────────────────────────────

function ResetModal({ onClose, onDone }) {
  const [typed,   setTyped]   = useState('');
  const [loading, setLoading] = useState(false);
  const [backup,  setBackup]  = useState(null);
  const ok = typed === 'erase all training data';

  async function handleReset() {
    setLoading(true);
    try {
      const data = await api.resetStats();
      setBackup(data.backup);
      onDone();
    } catch (e) {
      alert(e.message);
      setLoading(false);
    }
  }

  const overlay = { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.78)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: '1rem' };
  const box     = { background: 'var(--surface2)', borderRadius: '12px', padding: '1.25rem', width: '100%', maxWidth: '420px', display: 'flex', flexDirection: 'column', gap: '1rem' };
  const inp     = { padding: '0.7rem 0.85rem', minHeight: '46px', border: '1px solid var(--border)', borderRadius: '8px', background: 'var(--input-bg)', color: 'var(--text)', width: '100%', boxSizing: 'border-box', fontSize: '16px' };

  if (backup) return (
    <div style={overlay}>
      <div style={box}>
        <strong style={{ color: 'var(--text)', fontSize: '1rem' }}>Data reset complete</strong>
        <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--muted)', lineHeight: 1.5 }}>All training data deleted. Backup saved to:</p>
        <code style={{ fontSize: '0.78rem', color: 'var(--dim)', background: 'var(--surface)', padding: '0.6rem 0.75rem', borderRadius: '6px', wordBreak: 'break-all' }}>{backup}</code>
        <button onClick={onClose} style={{ padding: '0.85rem', minHeight: '48px', border: 'none', borderRadius: '8px', background: 'var(--btn)', color: 'var(--btn-text)', fontWeight: '700', fontSize: '0.95rem', cursor: 'pointer' }}>Done</button>
      </div>
    </div>
  );

  return (
    <div style={overlay} onClick={e => e.target === e.currentTarget && onClose()}>
      <div style={box}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong style={{ color: '#e05c8a', fontSize: '1rem' }}>Reset all training data</strong>
          <button onClick={onClose} aria-label="Close"
            style={{ background: 'none', border: 'none', color: 'var(--muted)', fontSize: '1.5rem', cursor: 'pointer', lineHeight: 1, width: '40px', height: '40px', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '-8px' }}>✕</button>
        </div>
        <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--muted)', lineHeight: 1.55 }}>
          Permanently deletes all sessions, logged sets, check-ins, and set targets.
          A timestamped backup is created before deletion.
        </p>
        <div>
          <p style={{ margin: '0 0 0.35rem', fontSize: '0.8rem', color: 'var(--dim)' }}>Type to confirm:</p>
          <p style={{ margin: '0 0 0.5rem', fontSize: '0.85rem', fontStyle: 'italic', color: 'var(--muted)', userSelect: 'all' }}>erase all training data</p>
          <input value={typed} onChange={e => setTyped(e.target.value)} placeholder="Type the phrase above…"
            autoFocus style={inp} />
        </div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button onClick={onClose}
            style={{ flex: 1, padding: '0.85rem', minHeight: '48px', border: '1px solid var(--border)', borderRadius: '8px', background: 'none', color: 'var(--text)', fontSize: '0.95rem', fontWeight: '500', cursor: 'pointer' }}>Cancel</button>
          <button onClick={handleReset} disabled={!ok || loading}
            style={{ flex: 1, padding: '0.85rem', minHeight: '48px', border: 'none', borderRadius: '8px', background: ok ? '#c0392b' : 'var(--surface)', color: ok ? '#fff' : 'var(--dim)', fontWeight: '700', fontSize: '0.95rem', cursor: ok ? 'pointer' : 'not-allowed', transition: 'background 0.15s' }}>
            {loading ? 'Resetting…' : 'Reset everything'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Restore modal ─────────────────────────────────────────────────────────────

function RestoreModal({ file, data, onClose }) {
  const [typed,   setTyped]   = useState('');
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState(null);
  const [done,    setDone]    = useState(null);
  const ok = typed === 'replace my data';
  const sets = data.sessions.reduce((n, s) => n + (s.sets?.length ?? 0), 0);

  async function handleRestore() {
    setLoading(true); setError(null);
    try { setDone(await api.importData(data)); }
    catch (e) { setError(e.serverError ?? 'Restore failed. Your data has not been changed.'); setLoading(false); }
  }

  const overlay = { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.78)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: '1rem' };
  const box     = { background: 'var(--surface2)', borderRadius: '12px', padding: '1.25rem', width: '100%', maxWidth: '420px', display: 'flex', flexDirection: 'column', gap: '1rem' };
  const inp     = { padding: '0.7rem 0.85rem', minHeight: '46px', border: '1px solid var(--border)', borderRadius: '8px', background: 'var(--input-bg)', color: 'var(--text)', width: '100%', boxSizing: 'border-box', fontSize: '16px' };
  const btn     = { flex: 1, padding: '0.85rem', minHeight: '48px', borderRadius: '8px', fontSize: '0.95rem', cursor: 'pointer' };

  if (done) return (
    <div style={overlay}>
      <div style={box}>
        <strong style={{ color: 'var(--text)', fontSize: '1rem' }}>Restore complete</strong>
        <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--muted)', lineHeight: 1.5 }}>
          Restored {done.plans} plans, {done.sessions} sessions and {done.sets} sets.
          {done.backup && <> The previous database was saved as <code style={{ wordBreak: 'break-all' }}>{done.backup}</code>.</>}
        </p>
        <button onClick={() => window.location.reload()} style={{ ...btn, border: 'none', background: 'var(--btn)', color: 'var(--btn-text)', fontWeight: '700' }}>Reload</button>
      </div>
    </div>
  );

  return (
    <div style={overlay} onClick={e => e.target === e.currentTarget && !loading && onClose()}>
      <div style={box}>
        <strong style={{ color: 'var(--text)', fontSize: '1rem' }}>Restore from backup</strong>
        <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--muted)', lineHeight: 1.55 }}>
          <span style={{ wordBreak: 'break-all' }}>{file}</span>
          {data.exported_at && <> was exported on {data.exported_at.slice(0, 10)}</>} and holds {data.plans.length} plans,
          {' '}{data.sessions.length} sessions and {sets} logged sets.
        </p>
        <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--muted)', lineHeight: 1.55 }}>
          Restoring <strong style={{ color: 'var(--text)' }}>replaces all of your current plans and workout history</strong> with
          the file&apos;s contents. A copy of the database is saved on the server first.
        </p>
        <div>
          <p style={{ margin: '0 0 0.35rem', fontSize: '0.8rem', color: 'var(--dim)' }}>Type to confirm:</p>
          <p style={{ margin: '0 0 0.5rem', fontSize: '0.85rem', fontStyle: 'italic', color: 'var(--muted)', userSelect: 'all' }}>replace my data</p>
          <input value={typed} onChange={e => setTyped(e.target.value)} placeholder="Type the phrase above…" autoFocus style={inp} />
        </div>
        {error && <p style={{ margin: 0, color: 'var(--danger)', fontSize: '0.85rem' }}>{error}</p>}
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button onClick={onClose} disabled={loading} style={{ ...btn, border: '1px solid var(--border)', background: 'none', color: 'var(--text)', fontWeight: '500' }}>Cancel</button>
          <button onClick={handleRestore} disabled={!ok || loading}
            style={{ ...btn, border: 'none', background: ok ? 'var(--btn)' : 'var(--surface)', color: ok ? 'var(--btn-text)' : 'var(--dim)', fontWeight: '700', cursor: ok ? 'pointer' : 'not-allowed' }}>
            {loading ? 'Restoring…' : 'Restore'}
          </button>
        </div>
      </div>
    </div>
  );
}

async function downloadExport(type, scope) {
  const res = await fetch(`/api/stats/export?type=${type}&scope=${scope}`, { credentials: 'include' });
  if (!res.ok) throw new Error(`Export failed (${res.status})`);
  const ct = res.headers.get('Content-Type') ?? '';
  const json = type === 'full_json';
  if (!ct.startsWith(json ? 'application/json' : 'text/csv')) throw new Error('Export failed — server returned unexpected content type. Try restarting the server.');
  const cd       = res.headers.get('Content-Disposition') ?? '';
  const filename = cd.match(/filename="([^"]+)"/)?.[1] ?? `${type}.${json ? 'json' : 'csv'}`;
  const blob     = await res.blob();
  const url      = URL.createObjectURL(blob);
  const a        = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

const EXPORTS = [
  { type: 'exercise_history', label: 'Exercise history',  desc: 'Per-exercise stats for every session — sets, max weight, volume' },
  { type: 'sessions',         label: 'Session summary',   desc: 'One row per workout — exercises, sets, total volume' },
  { type: 'personal_bests',   label: 'Personal bests',    desc: 'Highest weight ever logged per exercise' },
  { type: 'weekly_volume',    label: 'Weekly volume',     desc: 'Sessions, sets, and total volume by week' },
];


const card = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '14px', padding: '14px' };
const h3   = { margin: '0 0 0.3rem', fontSize: '0.95rem', fontWeight: 700, color: 'var(--text)' };
const sub  = { margin: '0 0 0.85rem', fontSize: '0.82rem', color: 'var(--muted)', lineHeight: 1.45 };

export function DataTools() {
  const [scope,      setScope]      = useState('all');
  const [showReset,  setShowReset]  = useState(false);
  const [exporting,  setExporting]  = useState(null);
  const [restore,    setRestore]    = useState(null); // { file, data }
  const [restoreErr, setRestoreErr] = useState(null);

  async function handleRestoreFile(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setRestoreErr(null);
    try {
      const data = JSON.parse(await f.text());
      if (data?.format !== 'fitnesstrack-export' || !Array.isArray(data.sessions) || !Array.isArray(data.plans))
        throw new Error('not an export');
      setRestore({ file: f.name, data });
    } catch { setRestoreErr('That file is not a FitnessTrack backup.'); }
  }

  async function handleExport(type) {
    setExporting(type);
    try { await downloadExport(type, scope); }
    catch (e) { alert(e.message); }
    finally   { setExporting(null); }
  }

  const btn = { padding: '0.6rem 1rem', minHeight: '44px', border: '1px solid var(--border)', borderRadius: '10px', background: 'var(--surface2)', color: 'var(--text)', fontSize: '0.88rem', fontWeight: 500, cursor: 'pointer' };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <section style={card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.3rem' }}>
          <h3 style={{ ...h3, margin: 0 }}>Export data</h3>
          <div role="group" aria-label="Export scope" style={{ display: 'flex', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: '10px', padding: '3px' }}>
            {[['all', 'All time'], ['active', 'This plan']].map(([s, l]) => (
              <button key={s} type="button" onClick={() => setScope(s)} aria-pressed={scope === s}
                style={{ height: '32px', padding: '0 10px', border: 'none', borderRadius: '8px', fontSize: '0.8rem', fontWeight: scope === s ? 600 : 500, cursor: 'pointer', background: scope === s ? 'var(--surface3)' : 'transparent', color: scope === s ? 'var(--text)' : 'var(--muted)' }}>
                {l}
              </button>
            ))}
          </div>
        </div>
        <p style={sub}>CSV files, always in kg.</p>
        {EXPORTS.map(({ type, label, desc }, i) => (
          <div key={type} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.6rem 0', borderTop: i ? '1px solid var(--border)' : 'none' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: '0.9rem', color: 'var(--text)', fontWeight: 500 }}>{label}</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--dim)', marginTop: '0.15rem', lineHeight: 1.4 }}>{desc}</div>
            </div>
            <button type="button" onClick={() => handleExport(type)} disabled={exporting !== null} aria-label={`Download ${label} CSV`}
              style={{ ...btn, padding: '0.5rem 0.85rem', color: exporting === type ? 'var(--dim)' : 'var(--text)', cursor: exporting !== null ? 'not-allowed' : 'pointer', flexShrink: 0 }}>
              {exporting === type ? '…' : 'CSV'}
            </button>
          </div>
        ))}
      </section>

      <section style={card}>
        <h3 style={h3}>Backup &amp; restore</h3>
        <p style={sub}>A complete copy of your plans, targets and every logged set, as one file. Use it to move to a new server or to recover.</p>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button type="button" onClick={() => handleExport('full_json')} disabled={exporting !== null}
            style={{ ...btn, cursor: exporting !== null ? 'not-allowed' : 'pointer' }}>
            {exporting === 'full_json' ? 'Preparing…' : 'Download full backup'}
          </button>
          <label style={{ ...btn, display: 'inline-flex', alignItems: 'center', background: 'none', boxSizing: 'border-box' }}>
            Restore from backup…
            <input type="file" accept="application/json,.json" onChange={handleRestoreFile} style={{ display: 'none' }} />
          </label>
        </div>
        {restoreErr && <p style={{ margin: '0.6rem 0 0', color: 'var(--danger)', fontSize: '0.85rem' }}>{restoreErr}</p>}
      </section>

      <section style={{ ...card, borderColor: '#4a2326' }}>
        <h3 style={{ ...h3, color: 'var(--danger)' }}>Danger zone</h3>
        <p style={sub}>Permanently delete all training data. A backup is created automatically before deletion.</p>
        <button type="button" onClick={() => setShowReset(true)}
          style={{ ...btn, border: '1px solid var(--danger)', background: 'none', color: 'var(--danger)' }}>
          Reset training data…
        </button>
      </section>

      {showReset && <ResetModal onClose={() => setShowReset(false)} onDone={() => {}} />}
      {restore && <RestoreModal file={restore.file} data={restore.data} onClose={() => setRestore(null)} />}
    </div>
  );
}
