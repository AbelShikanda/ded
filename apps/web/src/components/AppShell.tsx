import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Home, Sun, BookOpen, Inbox, CalendarDays, CheckSquare, Handshake, Target, Library, Brain, FileText, Share2, Settings,
  Lock, LogOut, Search, Menu, PanelLeftClose, PanelLeftOpen, Download, CloudOff, RefreshCw, WifiOff, X, RotateCw, Share,
} from 'lucide-react';
import { APP_NAME, APP_VERSION } from '@ded/shared';
import { useAuthStore } from '../state/auth';
import { useSyncStore } from '../state/sync';
import { useDataStore } from '../state/data';
import { NotificationsBell } from './NotificationsBell';
import { PWA_EVENT, applyPwaUpdate, dismissInstallPrompt, getPwaState, promptPwaInstall } from '../lib/pwa';
import { toast } from './ui';

const NAV: { section: string; items: { to: string; label: string; icon: JSX.Element; end?: boolean }[] }[] = [
  { section: 'Overview', items: [
    { to: '/', label: 'Home', icon: <Home size={17} />, end: true },
    { to: '/day', label: 'My Day', icon: <Sun size={17} /> },
  ] },
  { section: 'Journal', items: [
    { to: '/diary', label: 'Diary', icon: <BookOpen size={17} /> },
    { to: '/inbox', label: 'Inbox', icon: <Inbox size={17} /> },
    { to: '/calendar', label: 'Calendar', icon: <CalendarDays size={17} /> },
  ] },
  { section: 'Execute', items: [
    { to: '/tasks', label: 'Tasks', icon: <CheckSquare size={17} /> },
    { to: '/commitments', label: 'Commitments', icon: <Handshake size={17} /> },
    { to: '/goals', label: 'Goals', icon: <Target size={17} /> },
  ] },
  { section: 'Knowledge', items: [
    { to: '/knowledge', label: 'Knowledgebase', icon: <Library size={17} /> },
    { to: '/intelligence', label: 'Intelligence', icon: <Brain size={17} /> },
    { to: '/reports', label: 'Reports', icon: <FileText size={17} /> },
  ] },
  { section: 'Collaborate', items: [
    { to: '/shared', label: 'Shared', icon: <Share2 size={17} /> },
  ] },
];

const ROUTE_TITLES: Record<string, string> = {
  '/': 'Home',
  '/day': 'My Day',
  '/diary': 'Diary',
  '/inbox': 'Inbox',
  '/calendar': 'Calendar',
  '/tasks': 'Tasks',
  '/commitments': 'Commitments',
  '/goals': 'Goals',
  '/knowledge': 'Knowledgebase',
  '/intelligence': 'Intelligence',
  '/reports': 'Reports',
  '/shared': 'Shared',
  '/search': 'Search',
  '/settings': 'Settings',
};

function routeTitle(pathname: string): string {
  if (pathname.startsWith('/diary/')) return 'Diary';
  if (pathname.startsWith('/settings')) return 'Settings';
  return ROUTE_TITLES[pathname] ?? APP_NAME;
}

function SyncBadge({ compact }: { compact?: boolean }) {
  const state = useSyncStore((s) => s.state);
  const pending = useSyncStore((s) => s.pending);
  const conflicts = useSyncStore((s) => s.conflicts);
  const mode = useAuthStore((s) => s.mode);
  const label = mode === 'local' ? 'Local only' : state === 'syncing' ? 'Syncing…' : state === 'offline' ? 'Offline' : state === 'error' ? 'Sync error' : pending > 0 ? `${pending} pending` : 'Synced';
  const dotClass = mode === 'local' ? 'warn' : state === 'offline' || state === 'error' ? 'err' : state === 'syncing' || pending > 0 ? 'warn' : 'on';
  const title = mode === 'local' ? 'Local demo mode: data stays in this browser' : state === 'error' ? useSyncStore.getState().error ?? 'Sync error' : conflicts.length ? `${conflicts.length} conflict(s) to resolve` : 'Sync status';
  if (compact) return <span className={`badge-dot ${dotClass}`} title={label} />;
  return <span className="sync-chip" title={title}><span className={`badge-dot ${dotClass}`} /> {label}{mode === 'server' && conflicts.length > 0 ? ` · ${conflicts.length} conflict${conflicts.length > 1 ? 's' : ''}` : ''}</span>;
}

export function LocalModeBanner() {
  const mode = useAuthStore((s) => s.mode);
  const [dismissed, setDismissed] = useState(false);
  if (mode !== 'local' || dismissed) return null;
  return (
    <div className="local-banner">
      <CloudOff size={16} style={{ flex: '0 0 16px', marginTop: 1 }} />
      <div className="grow">
        <strong>Local demo mode.</strong> No API server was detected, so your account and diary live only in this browser (IndexedDB) and nothing is uploaded. Server features — sync across devices, sharing, email verification, AI providers and document extraction — need the API running on port 8400.
      </div>
      <button className="icon-btn" style={{ width: 24, height: 24 }} onClick={() => setDismissed(true)} aria-label="Dismiss"><X size={13} /></button>
    </div>
  );
}

function InstallPrompt() {
  const [pwa, setPwa] = useState(() => getPwaState());
  useEffect(() => {
    const on = () => setPwa(getPwaState());
    window.addEventListener(PWA_EVENT, on);
    return () => window.removeEventListener(PWA_EVENT, on);
  }, []);
  if (pwa.installed || pwa.installDismissed) return null;
  const showNative = pwa.canInstall;
  const showIos = pwa.isIos && !showNative;
  if (!showNative && !showIos) return null;
  const install = async () => {
    const outcome = await promptPwaInstall();
    if (outcome === 'accepted') toast('Installing Executive Diary…', 'success');
    setPwa(getPwaState());
  };
  const dismiss = () => { dismissInstallPrompt(); setPwa(getPwaState()); };
  return (
    <div className="install-banner">
      {showIos ? <Share size={15} /> : <Download size={15} />}
      <span className="grow">{showNative ? 'Install the Executive Diary as an app for offline access and a full-screen experience.' : 'Install on iPhone or iPad: tap Share → “Add to Home Screen”.'}</span>
      {showNative && <button className="btn btn-primary btn-sm" onClick={() => void install()}>Install</button>}
      <button className="icon-btn" style={{ width: 24, height: 24 }} onClick={dismiss} aria-label="Dismiss install prompt"><X size={13} /></button>
    </div>
  );
}

function OfflineBanner() {
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  useEffect(() => {
    const update = () => setOffline(navigator.onLine === false);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  if (!offline) return null;
  return (
    <div className="offline-banner" role="status">
      <WifiOff size={16} style={{ flex: '0 0 16px', marginTop: 1 }} />
      <div className="grow"><strong>You’re offline.</strong> The app shell and your diary data are available on this device. Changes are saved locally and sync automatically when the connection returns.</div>
    </div>
  );
}

function UpdateToast() {
  const [show, setShow] = useState(() => getPwaState().updateAvailable);
  useEffect(() => {
    const onUpdate = () => setShow(true);
    const onState = () => { if (getPwaState().updateAvailable) setShow(true); };
    window.addEventListener('ded:pwa-update', onUpdate);
    window.addEventListener(PWA_EVENT, onState);
    return () => { window.removeEventListener('ded:pwa-update', onUpdate); window.removeEventListener(PWA_EVENT, onState); };
  }, []);
  if (!show) return null;
  return (
    <div className="update-toast" role="status">
      <RotateCw size={15} /> A new version of the diary is ready.
      <button className="btn btn-primary btn-sm" onClick={() => void applyPwaUpdate()}>Update now</button>
      <button className="icon-btn" style={{ width: 24, height: 24 }} onClick={() => setShow(false)} aria-label="Later"><X size={13} /></button>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const mode = useAuthStore((s) => s.mode);
  const logout = useAuthStore((s) => s.logout);
  const lock = useAuthStore((s) => s.lock);
  const entries = useDataStore((s) => s.entries);
  const [collapsed, setCollapsed] = useState<boolean>(() => { try { return localStorage.getItem('ded_sidebar_collapsed') === '1'; } catch { return false; } });
  const [query, setQuery] = useState('');
  const mainRef = useRef<HTMLElement>(null);
  const firstRoute = useRef(true);
  useEffect(() => {
    const onReady = () => toast('App cached for offline use — you can open the diary without a connection.', 'success');
    window.addEventListener('ded:pwa-offline-ready', onReady);
    return () => window.removeEventListener('ded:pwa-offline-ready', onReady);
  }, []);
  useEffect(() => { if (location.pathname === '/search') { const q = new URLSearchParams(location.search).get('q'); if (q !== null) setQuery(q); } }, [location.pathname, location.search]);
  useEffect(() => {
    const label = routeTitle(location.pathname);
    document.title = location.pathname === '/' ? APP_NAME : `${label} · ${APP_NAME}`;
    if (firstRoute.current) { firstRoute.current = false; return; }
    const frame = window.requestAnimationFrame(() => mainRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [location.pathname]);
  const inboxCount = useMemo(() => entries.filter((e) => e.date === null && !e.archived && e.status !== 'published').length, [entries]);

  const toggleCollapsed = () => setCollapsed((v) => { const n = !v; try { localStorage.setItem('ded_sidebar_collapsed', n ? '1' : '0'); } catch { /* ignore */ } return n; });
  const submitSearch = (e: React.FormEvent) => { e.preventDefault(); const q = query.trim(); if (q) navigate(`/search?q=${encodeURIComponent(q)}`); else navigate('/search'); };

  const sidebar = (
    <>
      <div className="sidebar-brand">
        <div className="brand-mark">D</div>
        <div className="brand-text"><strong>Executive Diary</strong><span>Private · Yours</span></div>
      </div>
      <nav className="sidebar-nav" aria-label="Main navigation">
        {NAV.map((group) => (
          <div key={group.section}>
            <div className="nav-section">{group.section}</div>
            {group.items.map((item) => (
              <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`} title={item.label}>
                {item.icon}<span className="nav-label">{item.label}</span>
                {item.to === '/inbox' && inboxCount > 0 && <span className="nav-badge">{inboxCount}</span>}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      <div className="sidebar-footer">
        <div className="row between" style={{ padding: '2px 6px 6px' }}>
          <SyncBadge />
          <span className="tiny faint">v{APP_VERSION}</span>
        </div>
        <NavLink to="/settings" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`} title="Settings"><Settings size={17} /><span className="nav-label">Settings</span></NavLink>
        {user?.hasPin && <button className="nav-item" style={{ background: 'none', textAlign: 'left', width: '100%' }} onClick={() => lock()} title="Lock diary"><Lock size={17} /><span className="nav-label">Lock</span></button>}
        <button className="nav-item" style={{ background: 'none', textAlign: 'left', width: '100%' }} onClick={() => void logout()} title="Sign out"><LogOut size={17} /><span className="nav-label">Sign out</span></button>
      </div>
    </>
  );

  return (
    <>
      <a className="skip-link" href="#main-content" onClick={(e) => { e.preventDefault(); mainRef.current?.focus(); }}>Skip to main content</a>
      <div className="app-shell">
      <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`}>
        {sidebar}
        <button className="icon-btn" onClick={toggleCollapsed} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed} style={{ position: 'absolute', top: 16, right: collapsed ? 16 : -14, background: 'var(--panel-2)', border: '1px solid var(--border-strong)', width: 28, height: 28 }}>
          {collapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
        </button>
      </aside>
      <div className="main-area">
        <header className="topbar">
          <div className="auth-mobile-brand show-mobile" style={{ marginBottom: 0 }}>
            <div className="brand-mark" style={{ width: 30, height: 30, fontSize: 16, flexBasis: 30 }}>D</div>
          </div>
          <form className="topbar-search" onSubmit={submitSearch} role="search">
            <Search size={15} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search diary, entries, tasks, knowledge…" aria-label="Search" />
          </form>
          <div className="topbar-spacer" />
          <div className="topbar-actions">
            {mode === 'server' && useSyncStore.getState().state === 'error' && (
              <button className="icon-btn" title="Retry sync" onClick={() => window.dispatchEvent(new Event('ded:prefs-dirty'))}><RefreshCw size={17} /></button>
            )}
            <span className="show-mobile"><NotificationsBell /></span>
            <span className="hide-mobile"><NotificationsBell /></span>
            {user?.hasPin && <button className="icon-btn hide-mobile" title="Lock diary" onClick={() => lock()}><Lock size={17} /></button>}
            <NavLink to="/settings" className="icon-btn hide-mobile" title="Settings" aria-label="Settings"><Settings size={17} /></NavLink>
            <button className="icon-btn hide-mobile" title="Sign out" onClick={() => void logout()} aria-label="Sign out"><LogOut size={17} /></button>
          </div>
        </header>
        <main id="main-content" ref={mainRef} tabIndex={-1} className="content">
          <OfflineBanner />
          <LocalModeBanner />
          <InstallPrompt />
          {children}
        </main>
      </div>
      <nav className="mobile-nav" aria-label="Mobile navigation">
        <NavLink to="/" end className={({ isActive }) => isActive ? 'active' : ''}><Home size={19} /><span>Home</span></NavLink>
        <NavLink to="/diary" className={({ isActive }) => isActive ? 'active' : ''}><BookOpen size={19} /><span>Diary</span></NavLink>
        <NavLink to="/day" className={({ isActive }) => isActive ? 'active' : ''}><Sun size={19} /><span>My Day</span></NavLink>
        <NavLink to="/tasks" className={({ isActive }) => isActive ? 'active' : ''}><CheckSquare size={19} /><span>Tasks</span></NavLink>
        <NavLink to="/settings" className={({ isActive }) => isActive ? 'active' : ''}><Menu size={19} /><span>More</span></NavLink>
      </nav>
      <UpdateToast />
      </div>
    </>
  );
}
