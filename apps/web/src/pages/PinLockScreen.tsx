import { useEffect, useState } from 'react';
import { Delete, LogOut, Lock } from 'lucide-react';
import { useAuthStore } from '../state/auth';
import { ApiError } from '../api/client';

export function PinLockScreen() {
  const user = useAuthStore((s) => s.user);
  const pinMeta = useAuthStore((s) => s.pinMeta);
  const unlock = useAuthStore((s) => s.unlock);
  const logout = useAuthStore((s) => s.logout);
  const length = pinMeta?.length ?? 4;
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [attemptKey, setAttemptKey] = useState(0);

  const submit = async (value: string) => {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      await unlock(value);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not unlock. Try again.');
      setPin('');
      setAttemptKey((k) => k + 1);
    } finally { setBusy(false); }
  };
  const press = (digit: string) => {
    if (busy) return;
    setError(null);
    const next = (pin + digit).slice(0, length);
    setPin(next);
    if (next.length === length) void submit(next);
  };
  const back = () => { if (!busy) { setPin((p) => p.slice(0, -1)); setError(null); } };

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') press(e.key);
      else if (e.key === 'Backspace') back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
  return (
    <div className="pin-screen">
      <div className="pin-card">
        <div className="brand-mark" style={{ margin: '0 auto 12px', width: 44, height: 44, fontSize: 23 }}><Lock size={20} /></div>
        <div className="eyebrow">Diary locked</div>
        <h1 style={{ fontSize: 26, marginTop: 4 }}>{user?.name ? `Welcome back, ${user.name.split(/\s+/)[0]}` : 'Welcome back'}</h1>
        <p className="small muted" id="pin-instructions" style={{ marginTop: 6 }}>Enter your {length}-digit PIN to open your diary.</p>
        <div className="pin-dots" key={attemptKey} aria-hidden="true">
          {Array.from({ length }).map((_, i) => <span key={i} className={`pin-dot ${i < pin.length ? 'filled' : ''}`} />)}
        </div>
        <div className="sr-only" role="status" aria-live="polite">{busy ? 'Verifying PIN' : `${pin.length} of ${length} digits entered`}</div>
        <div style={{ minHeight: 20 }} className={error ? 'auth-error' : ''} role={error ? 'alert' : undefined}>{busy ? <span className="small muted">Verifying…</span> : error}</div>
        <div className="pin-pad" role="group" aria-label="PIN keypad" aria-describedby="pin-instructions">
          {keys.map((k) => <button key={k} className="pin-key" onClick={() => press(k)} disabled={busy}>{k}</button>)}
          <button className="pin-key ghost" onClick={() => void logout()} title="Sign out" aria-label="Sign out"><LogOut size={15} /></button>
          <button className="pin-key" onClick={() => press('0')} disabled={busy}>0</button>
          <button className="pin-key ghost" onClick={back} disabled={busy} aria-label="Delete digit"><Delete size={17} /></button>
        </div>
        <div className="hint" style={{ marginTop: 16 }}>Your PIN protects this screen. It does not encrypt the diary at rest. Data is encrypted in transit and sessions can be revoked in Settings → Security.</div>
      </div>
    </div>
  );
}
