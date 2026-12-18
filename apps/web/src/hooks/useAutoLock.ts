import { useEffect, useRef } from 'react';
import { useAuthStore } from '../state/auth';

const ACTIVITY = ['mousedown', 'keydown', 'touchstart', 'scroll', 'pointermove'] as const;

export function useAutoLock(): void {
  const status = useAuthStore((s) => s.status);
  const minutes = useAuthStore((s) => s.preferences.autoLockMinutes);
  const hasPin = useAuthStore((s) => s.user?.hasPin);
  const hiddenAt = useRef<number | null>(null);

  useEffect(() => {
    if (status !== 'authenticated' || !hasPin || !minutes || minutes <= 0) { hiddenAt.current = null; return; }
    let timer: ReturnType<typeof setTimeout> | null = null;
    const reset = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (useAuthStore.getState().status === 'authenticated') useAuthStore.getState().lock();
      }, minutes * 60_000);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') { hiddenAt.current = Date.now(); }
      else if (document.visibilityState === 'visible') {
        if (hiddenAt.current && Date.now() - hiddenAt.current >= minutes * 60_000) useAuthStore.getState().lock();
        hiddenAt.current = null; reset();
      }
    };
    for (const evt of ACTIVITY) window.addEventListener(evt, reset, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    reset();
    return () => {
      if (timer) clearTimeout(timer);
      for (const evt of ACTIVITY) window.removeEventListener(evt, reset);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [status, minutes, hasPin]);
}
