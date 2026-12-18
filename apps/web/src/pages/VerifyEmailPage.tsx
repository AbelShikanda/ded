import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, AlertTriangle, MailCheck } from 'lucide-react';
import { useAuthStore } from '../state/auth';
import { ApiError } from '../api/client';

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const verifyEmailToken = useAuthStore((s) => s.verifyEmailToken);
  const status = useAuthStore((s) => s.status);
  const mode = useAuthStore((s) => s.mode);
  const [state, setState] = useState<'idle' | 'verifying' | 'done' | 'error'>(token ? 'verifying' : 'idle');
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState('');
  const startedRef = useRef(false);

  const run = async (t: string) => {
    if (!t.trim()) { setError('Paste the verification token from your email.'); return; }
    setState('verifying'); setError(null);
    try { await verifyEmailToken(t.trim()); setState('done'); }
    catch (err) { setError(err instanceof ApiError ? err.message : 'Verification failed. The link may have expired.'); setState('error'); }
  };

  return (
    <div className="pin-screen" style={{ background: 'var(--bg)', backgroundImage: 'var(--bg-grad)' }}>
      <div className="card" style={{ width: '100%', maxWidth: 440, padding: 28 }}>
        <div className="brand-mark" style={{ marginBottom: 14 }}>{state === 'done' ? <CheckCircle2 size={18} /> : state === 'error' ? <AlertTriangle size={18} /> : <MailCheck size={18} />}</div>
        <h1 style={{ fontSize: 26 }}>Verify your email address</h1>
        {mode === 'local' && <p className="small muted" style={{ marginTop: 8 }}>Email verification applies to server accounts. In local mode your account is device-only and needs no email confirmation.</p>}
        {state === 'verifying' && <div className="row" style={{ marginTop: 14 }}><span className="spinner" /> Verifying your link…</div>}
        {state === 'done' && <p style={{ marginTop: 10 }}>Your email address is verified. {status === 'authenticated' || status === 'locked' ? 'You can close this page and return to your diary.' : 'You can now sign in.'}</p>}
        {state === 'error' && <div className="auth-error" style={{ marginTop: 12 }}>{error}</div>}
        {(state === 'idle' || state === 'error') && (
          <div className="stack" style={{ marginTop: 14 }}>
            <div className="field">
              <label htmlFor="vtoken">Verification token</label>
              <input id="vtoken" className="input" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="Paste the token from your verification email" />
            </div>
            <button className="btn btn-primary" onClick={() => void run(manual)}>Verify email</button>
          </div>
        )}
        <div style={{ marginTop: 18 }}>
          {status === 'authenticated' || status === 'locked'
            ? <Link to="/" className="btn">Return to diary</Link>
            : <Link to="/" className="btn">Go to sign in</Link>}
        </div>
      </div>
    </div>
  );
}
