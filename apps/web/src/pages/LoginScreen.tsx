import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Lock, Mail, User, ArrowRight, ShieldCheck, WifiOff, KeyRound } from 'lucide-react';
import { APP_NAME, APP_VERSION } from '@ded/shared';
import { useAuthStore } from '../state/auth';
import { ApiError } from '../api/client';

type Mode = 'login' | 'register' | 'forgot' | 'reset' | 'mfa';

export function LoginScreen() {
  const mode = useAuthStore((s) => s.mode);
  const storeError = useAuthStore((s) => s.error);
  const clearError = useAuthStore((s) => s.clearError);
  const notice = useAuthStore((s) => s.notice);
  const devVerify = useAuthStore((s) => s.devVerify);
  const devReset = useAuthStore((s) => s.devReset);
  const mfaChallenge = useAuthStore((s) => s.mfaChallenge);
  const login = useAuthStore((s) => s.login);
  const register = useAuthStore((s) => s.register);
  const forgotPassword = useAuthStore((s) => s.forgotPassword);
  const verifyMfa = useAuthStore((s) => s.verifyMfa);
  const cancelMfa = useAuthStore((s) => s.cancelMfa);
  const setNotice = useAuthStore((s) => s.setNotice);
  const navigate = useNavigate();

  const [view, setView] = useState<Mode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [info, setInfo] = useState<string | null>(null);

  const activeView: Mode = mfaChallenge && view !== 'register' && view !== 'forgot' ? 'mfa' : view;

  const switchView = (next: Mode) => {
    setView(next); setError(null); setInfo(null); clearError(); setNotice(null);
    if (next !== 'mfa') cancelMfa();
  };

  const finishOrError = (err: any) => {
    setOpening(false);
    if (err instanceof ApiError) setError(err.message);
    else setError(err?.message ?? 'Something went wrong. Please try again.');
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError(null); setInfo(null);
    if (activeView === 'login') {
      if (!email.trim() || !password) { setError('Enter your email and password.'); return; }
      setBusy(true); setOpening(true);
      try { await login(email, password); }
      catch (err) { finishOrError(err); }
      finally { setBusy(false); }
    } else if (activeView === 'register') {
      if (name.trim().length < 2) { setError('Please enter your full name.'); return; }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) { setError('Enter a valid email address.'); return; }
      if (password.length < 8) { setError('Password must be at least 8 characters.'); return; }
      if (password !== confirm) { setError('Passwords do not match.'); return; }
      setBusy(true); setOpening(true);
      try { await register(name, email, password); }
      catch (err) { finishOrError(err); }
      finally { setBusy(false); }
    } else if (activeView === 'forgot') {
      if (!email.trim()) { setError('Enter the email address of your account.'); return; }
      setBusy(true);
      try { await forgotPassword(email); setInfo('If an account exists for that address, a reset link has been sent.'); }
      catch (err) { setError(err instanceof ApiError ? err.message : 'Could not send reset email.'); }
      finally { setBusy(false); }
    } else if (activeView === 'mfa') {
      if (code.trim().length < 6) { setError('Enter your 6-digit authenticator code or a recovery code.'); return; }
      setBusy(true); setOpening(true);
      try { await verifyMfa(code); }
      catch (err) { finishOrError(err); setCode(''); }
      finally { setBusy(false); }
    }
  };

  const emailPreview = /reset-password\?token=([A-Za-z0-9_-]+)/.exec(devReset?.url ?? '')?.[1] ?? devReset?.token ?? '';
  const verifyPreview = /verify-email\?token=([A-Za-z0-9_-]+)/.exec(devVerify?.url ?? '')?.[1] ?? devVerify?.token ?? '';
  const year = new Date().getFullYear();

  return (
    <div className="auth-screen">
      <div className="auth-cover-side">
        <div className="cover-stage">
          <div className={`diary-cover ${opening ? 'cover-opening' : ''}`}>
            <div className="cover-emblem">D</div>
            <div className="cover-title">The Executive<br />Diary</div>
            <div className="cover-sub">Private · Deliberate · Yours</div>
            <div className="cover-year">{year}</div>
          </div>
          <div className="cover-caption">“A quiet place to think, plan, remember and become.”</div>
        </div>
      </div>
      <div className="auth-form-side">
        <div className="auth-form-wrap">
          <div className="auth-mobile-brand">
            <div className="brand-mark">D</div>
            <div><strong className="display" style={{ fontSize: 18 }}>{APP_NAME}</strong><div className="tiny muted">v{APP_VERSION}</div></div>
          </div>
          <div className="mode-banner">
            {mode === 'server' ? <><ShieldCheck size={13} /> Connected to server · encrypted session</> : <><WifiOff size={13} /> Local demo mode · no server detected</>}
          </div>

          {activeView === 'login' && (
            <>
              <h1>Welcome back</h1>
              <p className="auth-lead">Open your diary and pick up where you left off.</p>
            </>
          )}
          {activeView === 'register' && (
            <>
              <h1>Begin your diary</h1>
              <p className="auth-lead">{mode === 'server' ? 'Create your private account. Your records are scoped to you alone.' : 'Create a local account on this device. Nothing leaves this browser in local mode.'}</p>
            </>
          )}
          {activeView === 'forgot' && (
            <>
              <h1>Reset your password</h1>
              <p className="auth-lead">We’ll email you a secure reset link if an account exists for that address.</p>
            </>
          )}
          {activeView === 'mfa' && (
            <>
              <h1>Two-step verification</h1>
              <p className="auth-lead">Enter the 6-digit code from your authenticator app, or one of your recovery codes.</p>
            </>
          )}

          {(error || (!mfaChallenge && storeError)) && <div className="auth-error">{error ?? storeError}</div>}
          {notice && !error && <div className="auth-notice">{notice}</div>}
          {info && !error && <div className="auth-info">{info}</div>}
          {activeView === 'forgot' && emailPreview && (
            <div className="auth-info">
              <strong>Development mode:</strong> email delivery is not configured, so here is your reset link.{' '}
              <button className="link-btn" onClick={() => { setNotice(null); navigate(`/reset-password?token=${encodeURIComponent(emailPreview)}`); }}>Open reset page →</button>
            </div>
          )}

          <form onSubmit={submit} className="stack" noValidate>
            {activeView === 'register' && (
              <div className="field">
                <label htmlFor="name">Full name</label>
                <div style={{ position: 'relative' }}>
                  <User size={15} style={{ position: 'absolute', left: 11, top: 12, color: 'var(--muted)' }} />
                  <input id="name" className="input" style={{ paddingLeft: 34 }} value={name} onChange={(e) => setName(e.target.value)} placeholder="Alex Morgan" autoComplete="name" autoFocus />
                </div>
              </div>
            )}
            {activeView !== 'mfa' && (
              <div className="field">
                <label htmlFor="email">Email address</label>
                <div style={{ position: 'relative' }}>
                  <Mail size={15} style={{ position: 'absolute', left: 11, top: 12, color: 'var(--muted)' }} />
                  <input id="email" className="input" style={{ paddingLeft: 34 }} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" autoFocus={activeView !== 'register'} />
                </div>
              </div>
            )}
            {(activeView === 'login' || activeView === 'register') && (
              <div className="field">
                <label htmlFor="password">Password</label>
                <div style={{ position: 'relative' }}>
                  <Lock size={15} style={{ position: 'absolute', left: 11, top: 12, color: 'var(--muted)' }} />
                  <input id="password" className="input" style={{ paddingLeft: 34, paddingRight: 38 }} type={showPassword ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={activeView === 'register' ? 'At least 8 characters' : 'Your password'} autoComplete={activeView === 'register' ? 'new-password' : 'current-password'} />
                  <button type="button" className="icon-btn" style={{ position: 'absolute', right: 3, top: 3, width: 30, height: 30 }} onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff size={15} /> : <Eye size={15} />}</button>
                </div>
              </div>
            )}
            {activeView === 'register' && (
              <div className="field">
                <label htmlFor="confirm">Confirm password</label>
                <input id="confirm" className="input" type={showPassword ? 'text' : 'password'} value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Repeat your password" autoComplete="new-password" />
              </div>
            )}
            {activeView === 'mfa' && (
              <div className="field">
                <label htmlFor="mfa-code">Authentication code</label>
                <div style={{ position: 'relative' }}>
                  <KeyRound size={15} style={{ position: 'absolute', left: 11, top: 12, color: 'var(--muted)' }} />
                  <input id="mfa-code" className="input" style={{ paddingLeft: 34, letterSpacing: '.12em' }} value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456 or recovery code" autoComplete="one-time-code" autoFocus />
                </div>
              </div>
            )}
            <button className="btn btn-primary btn-lg" type="submit" disabled={busy}>
              {busy ? <span className="spinner" style={{ width: 15, height: 15, borderTopColor: 'var(--accent-contrast)' }} /> : null}
              {activeView === 'login' && 'Open diary'}
              {activeView === 'register' && 'Create account'}
              {activeView === 'forgot' && 'Send reset link'}
              {activeView === 'mfa' && 'Verify and continue'}
              {!busy && activeView !== 'forgot' && activeView !== 'mfa' && <ArrowRight size={16} />}
            </button>
          </form>

          <div className="row between" style={{ marginTop: 16, gap: 8, flexWrap: 'wrap' }}>
            {activeView === 'login' && (
              <>
                <span className="small muted">New here? <button className="link-btn" onClick={() => switchView('register')}>Create an account</button></span>
                {mode === 'server' && <button className="link-btn small" onClick={() => switchView('forgot')}>Forgot password?</button>}
              </>
            )}
            {activeView === 'register' && <span className="small muted">Already have an account? <button className="link-btn" onClick={() => switchView('login')}>Sign in</button></span>}
            {activeView === 'forgot' && <button className="link-btn small" onClick={() => switchView('login')}>← Back to sign in</button>}
            {activeView === 'mfa' && <button className="link-btn small" onClick={() => { cancelMfa(); setView('login'); setError(null); setCode(''); setOpening(false); setBusy(false); }}>← Use a different account</button>}
          </div>

          {mode === 'local' && activeView !== 'mfa' && (
            <div className="hint" style={{ marginTop: 18 }}>
              <strong>Local mode:</strong> accounts created here exist only on this device. To create a server account, sharing, AI and sync, start the API on port 8400 and reload. <Link to="/reset-password">Password reset</Link> is only available with the server.
            </div>
          )}

          <div className="tiny faint" style={{ marginTop: 22 }}>{APP_NAME} v{APP_VERSION} · Private by design</div>
        </div>
      </div>
    </div>
  );

}
