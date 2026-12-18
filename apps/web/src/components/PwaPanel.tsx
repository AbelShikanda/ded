import { useEffect, useState } from 'react';
import { CheckCircle2, Download, HardDrive, RefreshCw, ShieldCheck, Smartphone, WifiOff, ArrowUpCircle, Share } from 'lucide-react';
import { useAuthStore } from '../state/auth';
import {
  PWA_EVENT, checkForPwaUpdate, dismissInstallPrompt, getPwaState, getStorageInfo, promptPwaInstall, requestPersistentStorage,
} from '../lib/pwa';
import { formatBytes } from '../lib/format';
import { toast } from './ui';

export function PwaPanel() {
  const mode = useAuthStore((s) => s.mode);
  const [pwa, setPwa] = useState(() => getPwaState());
  const [storage, setStorage] = useState<{ usage: number; quota: number; persisted: boolean } | null>(null);
  const [checking, setChecking] = useState(false);
  const [asking, setAsking] = useState(false);

  const refresh = async () => {
    setPwa(getPwaState());
    setStorage(await getStorageInfo());
  };

  useEffect(() => {
    const onChange = () => setPwa(getPwaState());
    window.addEventListener(PWA_EVENT, onChange);
    void refresh();
    return () => window.removeEventListener(PWA_EVENT, onChange);
  }, []);

  const install = async () => {
    const outcome = await promptPwaInstall();
    if (outcome === 'accepted') toast('Installing Executive Diary…', 'success');
    else if (outcome === 'dismissed') toast('Installation dismissed. You can install later from this page.', 'info');
    else toast('Installation is not available in this browser right now. Use your browser menu → “Install app” or “Add to Home Screen”.', 'warning');
    setPwa(getPwaState());
  };

  const checkUpdates = async () => {
    setChecking(true);
    try {
      const result = await checkForPwaUpdate();
      if (result === 'update') toast('An update is available. Use the Update now button to apply it.', 'info');
      else if (result === 'uptodate') toast('You are on the latest version.', 'success');
      else toast('Update check unavailable. In development the service worker is disabled; use the production build.', 'warning');
    } finally { setChecking(false); setPwa(getPwaState()); }
  };

  const persist = async () => {
    setAsking(true);
    try {
      const ok = await requestPersistentStorage();
      toast(ok ? 'Persistent storage granted — your diary data is protected from automatic cleanup.' : 'Persistent storage was not granted. Your browser may still evict data under storage pressure; install the app and keep regular exports.', ok ? 'success' : 'warning');
      await refresh();
    } finally { setAsking(false); }
  };

  const usagePct = storage && storage.quota > 0 ? Math.min(100, Math.round((storage.usage / storage.quota) * 1000) / 10) : 0;
  return (
    <div className="stack">
      <div className="card">
        <div className="card-title" style={{ fontSize: 19, marginBottom: 6 }}><Smartphone size={17} style={{ verticalAlign: -2 }} /> Installable app</div>
        <div className="small muted" style={{ marginBottom: 12 }}>
          Install Executive Diary as a standalone app with its own icon, window and offline access. Installed apps get a full-screen experience and can be launched from the dock, home screen or the app shortcuts (Diary, My Day, Inbox, New task).
        </div>
        <div className="row wrap" style={{ gap: 8, marginBottom: 10 }}>
          <span className={`pill ${pwa.installed ? 'accent' : ''}`}>{pwa.installed ? <><CheckCircle2 size={11} /> Installed / standalone</> : 'Browser tab'}</span>
          <span className={`pill ${pwa.offlineReady ? 'accent' : mode === 'local' ? 'warn' : ''}`}><WifiOff size={11} /> {pwa.offlineReady ? 'App shell cached for offline use' : pwa.hasRegistration ? 'Caching app shell…' : 'Offline cache not active in this session'}</span>
          {pwa.updateAvailable && <span className="pill warn"><ArrowUpCircle size={11} /> Update available</span>}
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          {!pwa.installed && pwa.canInstall && <button className="btn btn-primary" onClick={() => void install()}><Download size={14} /> Install app</button>}
          {!pwa.installed && !pwa.canInstall && pwa.isIos && (
            <div className="row wrap" style={{ gap: 6 }}>
              <span className="pill"><Share size={11} /> Tap Share → Add to Home Screen</span>
              <button className="btn btn-sm" onClick={() => { dismissInstallPrompt(); toast('You can install later from Settings → App & Offline.', 'info'); }}>Dismiss</button>
            </div>
          )}
          {!pwa.installed && !pwa.canInstall && !pwa.isIos && (
            <div className="hint">Your browser may offer installation from its menu (Install app / Add to Home Screen). The install button appears automatically when the browser considers the app installable over HTTPS or localhost.</div>
          )}
          {pwa.installed && <div className="hint">You are running the installed app. Updates are delivered through the in-app update prompt.</div>}
        </div>
      </div>

      <div className="grid grid-2" style={{ gap: 14 }}>
        <div className="card">
          <div className="card-title" style={{ fontSize: 18, marginBottom: 6 }}><RefreshCw size={16} style={{ verticalAlign: -2 }} /> Updates</div>
          <div className="small muted" style={{ marginBottom: 10 }}>The app checks for a new version on launch, on returning to the tab and hourly. New versions are never forced: you choose when to reload.</div>
          {pwa.updateAvailable
            ? <div className="small" style={{ color: 'var(--warn)', fontWeight: 600, marginBottom: 8 }}>A new version is ready. Use the “Update now” prompt to apply it.</div>
            : <div className="hint" style={{ marginBottom: 8 }}>Auto-update checks are active in the production build.</div>}
          <button className="btn" onClick={() => void checkUpdates()} disabled={checking}><RefreshCw size={14} className={checking ? 'spin' : ''} /> {checking ? 'Checking…' : 'Check for updates'}</button>
        </div>

        <div className="card">
          <div className="card-title" style={{ fontSize: 18, marginBottom: 6 }}><HardDrive size={16} style={{ verticalAlign: -2 }} /> Device storage</div>
          <div className="small muted" style={{ marginBottom: 10 }}>Your diary is stored locally in IndexedDB for offline access. Requesting persistent storage asks the browser not to evict it automatically.</div>
          {storage ? (
            <>
              <div className="row between small" style={{ marginBottom: 5 }}><span><b>{formatBytes(storage.usage)}</b> used</span><span className="muted">{formatBytes(storage.quota)} available</span></div>
              <div className="progress" style={{ marginBottom: 8 }}><span style={{ width: `${Math.max(1, usagePct)}%` }} /></div>
              <div className="row wrap" style={{ gap: 6, marginBottom: 8 }}>
                <span className="pill">{usagePct}% of quota</span>
                <span className={`pill ${storage.persisted ? 'accent' : 'warn'}`}><ShieldCheck size={11} /> {storage.persisted ? 'Persistent storage granted' : 'Best-effort storage'}</span>
              </div>
            </>
          ) : <div className="hint" style={{ marginBottom: 8 }}>Storage information is not available in this browser.</div>}
          <div className="row wrap" style={{ gap: 8 }}>
            <button className="btn" onClick={() => void persist()} disabled={asking || storage?.persisted}><ShieldCheck size={14} /> {storage?.persisted ? 'Persistent storage active' : asking ? 'Requesting…' : 'Request persistent storage'}</button>
            <button className="btn btn-sm" onClick={() => void refresh()}>Refresh</button>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-title" style={{ fontSize: 18, marginBottom: 8 }}>How offline mode works</div>
        <div className="small muted" style={{ lineHeight: 1.7 }}>
          <p><b>App shell cached.</b> The interface, fonts, icons and assets are precached by the service worker, so the app opens even with no connection. API calls are never cached (network-only) to avoid leaking private data. After you sign in, a non-secret session snapshot is kept on this device so your cached diary opens offline; the session is re-validated with the server when you reconnect, and signing out removes the snapshot.</p>
          <p><b>Local-first data.</b> Diary pages, entries, tasks, commitments, goals, knowledge items, reminders and reports are saved to IndexedDB first. {mode === 'server' ? 'When you reconnect, queued changes sync automatically through the outbox; conflicts are surfaced for you to resolve.' : 'In local mode everything stays in this browser until you connect a server account.'}</p>
          <p><b>Install & update flow.</b> Install the app for standalone access, use the shortcuts for quick capture, and approve updates explicitly when a new version is ready. Browser notifications and reminders continue to work while the installed app is open.</p>
          <p className="tiny faint">Note: service workers require HTTPS or localhost. In the Vite development server the service worker is disabled intentionally; run the production preview (used by the desktop launcher) or the deployed site to test installation and offline caching.</p>
        </div>
      </div>
    </div>
  );
}
