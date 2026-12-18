import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { KeyRound, CheckCircle2 } from 'lucide-react';
import { useAuthStore } from '../state/auth';
import { ApiError } from '../api/client';

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const resetPassword = useAuthStore((s) => s.resetPassword);
  const mode = useAuthStore((s) => s.mode);
  const status = useAuthStore((s) => s.status);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError(null);
    if (!token) { setError('This reset link is missing its token.'); return; }
    if (password.length < 8) { setError('Password must be at least 8 characters.'); return; }
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setBusy(true);
    try { await resetPassword(token, password); setDone(true); }
    catch (err) { setError(err instanceof ApiError ? err.message : 'Could not reset password.'); }
    finally { setBusy(false); }
  };

  return (
    <div className="pin-screen" style={{ background: 'var(--bg)', backgroundImage: 'var(--bg-grad)' }}>
      <div className="card" style={{ width: '100%', maxWidth: 420, padding: 28 }}>
        <div className="brand-mark" style={{ marginBottom: 14 }}>{done ? <CheckCircle2 size={18} /> : <KeyRound size={18} />}</div>
        <h1 style={{ fontSize: 26 }}>Choose a new password</h1>
        {mode === 'local' && <p className="small muted" style={{ marginTop: 8 }}>Password reset by email is only available with the server. Local accounts are stored only on this device.</p>}
        {done ? (
          <>
            <p style={{ marginTop: 10 }}>Your password has been updated. All other sessions have been signed out.</p>
            <Link to="/" className="btn btn-primary" style={{ marginTop: 14 }}>{status === 'authenticated' || status === 'locked' ? 'Return to diary' : 'Go to sign in'}</Link>
          </>
        ) : (
          <form onSubmit={submit} className="stack" style={{ marginTop: 14 }}>
            {!token && <div className="auth-error">No reset token was found in the link. Request a new reset email from the sign-in screen.</div>}
            {error && <div className="auth-error" style={{ marginBottom: 0 }}>{error}</div>}
            <div className="field"><label htmlFor="rp-pass">New password</label><input id="rp-pass" className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" autoComplete="new-password" /></div>
            <div className="field"><label htmlFor="rp-confirm">Confirm new password</label><input id="rp-confirm" className="input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Repeat your password" autoComplete="new-password" /></div>
            <button className="btn btn-primary" type="submit" disabled={busy || !token}>{busy ? 'Updating…' : 'Update password'}</button>
          </form>
        )}
        <div style={{ marginTop: 16 }}><Link to="/" className="link-btn small">← Back to sign in</Link></div>
      </div>
    </div>
  );
}
