import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuthStore } from './state/auth';
import { useDataStore } from './state/data';
import { startSyncEngine, stopSyncEngine } from './lib/sync';
import { startNotificationScheduler, stopNotificationScheduler } from './lib/notifications';
import { useAutoLock } from './hooks/useAutoLock';
import { ToastViewport, Loading } from './components/ui';
import { AppShell } from './components/AppShell';
import { LoginScreen } from './pages/LoginScreen';
import { PinLockScreen } from './pages/PinLockScreen';
import { VerifyEmailPage } from './pages/VerifyEmailPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
const HomePage = lazy(() => import('./pages/HomePage').then((m) => ({ default: m.HomePage })));
const MyDayPage = lazy(() => import('./pages/MyDayPage').then((m) => ({ default: m.MyDayPage })));
const DiaryPage = lazy(() => import('./pages/DiaryPage').then((m) => ({ default: m.DiaryPage })));
const InboxPage = lazy(() => import('./pages/InboxPage').then((m) => ({ default: m.InboxPage })));
const CalendarPage = lazy(() => import('./pages/CalendarPage').then((m) => ({ default: m.CalendarPage })));
const TasksPage = lazy(() => import('./pages/TasksPage').then((m) => ({ default: m.TasksPage })));
const CommitmentsPage = lazy(() => import('./pages/CommitmentsPage').then((m) => ({ default: m.CommitmentsPage })));
const GoalsPage = lazy(() => import('./pages/GoalsPage').then((m) => ({ default: m.GoalsPage })));
const KnowledgePage = lazy(() => import('./pages/KnowledgePage').then((m) => ({ default: m.KnowledgePage })));
const IntelligencePage = lazy(() => import('./pages/IntelligencePage').then((m) => ({ default: m.IntelligencePage })));
const ReportsPage = lazy(() => import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const SharedPage = lazy(() => import('./pages/SharedPage').then((m) => ({ default: m.SharedPage })));
const SearchPage = lazy(() => import('./pages/SearchPage').then((m) => ({ default: m.SearchPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
import { APP_NAME } from '@ded/shared';

function Splash() {
  return (
    <div className="cover-splash">
      <div className="brand-mark">D</div>
      <div style={{ fontFamily: 'var(--font-display)', fontSize: 26, letterSpacing: '.04em' }}>{APP_NAME}</div>
      <span className="spinner" style={{ borderTopColor: '#d9b679' }} />
    </div>
  );
}

function RuntimeEffects() {
  const status = useAuthStore((s) => s.status);
  const mode = useAuthStore((s) => s.mode);
  const userId = useAuthStore((s) => s.user?.id ?? null);
  useEffect(() => {
    if (status === 'authenticated' && userId) {
      if (mode === 'server') startSyncEngine(userId); else startSyncEngine(userId);
      startNotificationScheduler(userId);
      void useDataStore.getState().load(userId);
    } else if (status === 'unauthenticated') {
      stopSyncEngine(); stopNotificationScheduler(); useDataStore.getState().reset();
    } else {
      stopSyncEngine(); stopNotificationScheduler();
    }
    return () => { stopSyncEngine(); stopNotificationScheduler(); };
  }, [status, mode, userId]);
  return null;
}

function AuthedRoutes() {
  return (
    <AppShell>
      <Suspense fallback={<Loading label="Opening page…" />}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/day" element={<MyDayPage />} />
          <Route path="/diary" element={<DiaryPage />} />
          <Route path="/diary/:date" element={<DiaryPage />} />
          <Route path="/inbox" element={<InboxPage />} />
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="/tasks" element={<TasksPage />} />
          <Route path="/commitments" element={<CommitmentsPage />} />
          <Route path="/goals" element={<GoalsPage />} />
          <Route path="/knowledge" element={<KnowledgePage />} />
          <Route path="/intelligence" element={<IntelligencePage />} />
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/shared" element={<SharedPage />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </AppShell>
  );
}

export function App() {
  const status = useAuthStore((s) => s.status);
  const mode = useAuthStore((s) => s.mode);
  const boot = useAuthStore((s) => s.boot);
  const loaded = useDataStore((s) => s.loaded);
  const location = useLocation();
  useAutoLock();

  useEffect(() => { void boot(); }, [boot]);

  const publicAuthPage = location.pathname === '/verify-email' || location.pathname === '/reset-password';
  if (publicAuthPage) {
    return (
      <>
        {status === 'booting' ? <Splash /> : location.pathname === '/verify-email' ? <VerifyEmailPage /> : <ResetPasswordPage />}
        <ToastViewport />
      </>
    );
  }

  return (
    <>
      <RuntimeEffects />
      {status === 'booting' ? <Splash />
        : status === 'unauthenticated' ? <LoginScreen />
        : status === 'locked' ? <PinLockScreen />
        : !loaded ? <Splash />
        : <AuthedRoutes />}
      <ToastViewport />
      {mode === 'local' && status === 'authenticated' && null}
    </>
  );
}
