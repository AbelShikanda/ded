import { registerSW } from 'virtual:pwa-register';

export const PWA_EVENT = 'ded:pwa-state';
const INSTALL_DISMISS_KEY = 'ded_pwa_install_dismissed_until';
const UPDATE_CHECK_INTERVAL = 60 * 60 * 1000;

let updateFn: ((reload?: boolean) => Promise<void>) | null = null;
let swRegistration: ServiceWorkerRegistration | null = null;
let offlineReady = false;
let updateAvailable = false;
let installEvent: (Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }> }) | null = null;
let installedFlag = false;
let lastUpdateCheck = 0;
let periodicTimer: ReturnType<typeof setInterval> | null = null;
let initialized = false;

function emit(): void {
  try { window.dispatchEvent(new Event(PWA_EVENT)); } catch { /* non-browser */ }
}

export function isStandalone(): boolean {
  try {
    return window.matchMedia('(display-mode: standalone)').matches
      || window.matchMedia('(display-mode: window-controls-overlay)').matches
      || window.matchMedia('(display-mode: minimal-ui)').matches
      || (navigator as any).standalone === true;
  } catch { return false; }
}

export function isIosDevice(): boolean {
  try {
    const ua = navigator.userAgent || '';
    return /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  } catch { return false; }
}

export function isInstallDismissed(): boolean {
  try {
    const until = Number(localStorage.getItem(INSTALL_DISMISS_KEY) || 0);
    return until > Date.now();
  } catch { return false; }
}

export function dismissInstallPrompt(days = 14): void {
  try { localStorage.setItem(INSTALL_DISMISS_KEY, String(Date.now() + days * 86_400_000)); } catch { /* ignore */ }
  emit();
}

export function getPwaState() {
  return {
    offlineReady,
    updateAvailable,
    canInstall: !!installEvent,
    installed: installedFlag || isStandalone(),
    isIos: isIosDevice(),
    installDismissed: isInstallDismissed(),
    hasRegistration: !!swRegistration,
    secureContext: typeof window !== 'undefined' ? window.isSecureContext !== false : false,
  };
}

export function initPwa(): void {
  if (initialized) return;
  initialized = true;
  if (typeof window === 'undefined') return;

  installedFlag = isStandalone();
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvent = e as any;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    installedFlag = true;
    installEvent = null;
    emit();
  });
  try {
    window.matchMedia('(display-mode: standalone)').addEventListener('change', () => emit());
  } catch { /* older browsers */ }

  try {
    updateFn = registerSW({
      immediate: true,
      onNeedRefresh() {
        updateAvailable = true;
        emit();
        window.dispatchEvent(new Event('ded:pwa-update'));
      },
      onOfflineReady() {
        offlineReady = true;
        emit();
        window.dispatchEvent(new Event('ded:pwa-offline-ready'));
      },
      onRegisteredSW(_swUrl, registration) {
        swRegistration = registration ?? null;
        // On repeat visits the SW is already active; the shell is cached even though install events do not replay.
        if (registration?.active) offlineReady = true;
        emit();
        if (registration && !periodicTimer) {
          periodicTimer = setInterval(() => { void checkForPwaUpdate().catch(() => {}); }, UPDATE_CHECK_INTERVAL);
        }
      },
      onRegisterError() { /* service worker unavailable */ },
    });
  } catch { /* service worker unavailable */ }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && swRegistration && !updateAvailable && Date.now() - lastUpdateCheck > 5 * 60 * 1000) {
      void checkForPwaUpdate().catch(() => {});
    }
  });
}

export async function promptPwaInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const ev = installEvent;
  if (!ev) return 'unavailable';
  installEvent = null;
  emit();
  try {
    await ev.prompt();
    const choice = await ev.userChoice;
    if (choice.outcome === 'accepted') {
      installedFlag = true;
      emit();
    }
    return choice.outcome;
  } catch {
    return 'unavailable';
  }
}

export async function applyPwaUpdate(): Promise<void> {
  updateAvailable = false;
  emit();
  if (updateFn) await updateFn(true);
  else window.location.reload();
}

export async function checkForPwaUpdate(): Promise<'update' | 'uptodate' | 'unavailable'> {
  if (!swRegistration) return 'unavailable';
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'unavailable';
  lastUpdateCheck = Date.now();
  try {
    await swRegistration.update();
  } catch {
    return 'unavailable';
  }
  if (swRegistration.waiting) {
    updateAvailable = true;
    emit();
    window.dispatchEvent(new Event('ded:pwa-update'));
    return 'update';
  }
  return 'uptodate';
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch { return false; }
}

export async function isStoragePersisted(): Promise<boolean> {
  try { return (await navigator.storage?.persisted?.()) ?? false; } catch { return false; }
}

export async function getStorageInfo(): Promise<{ usage: number; quota: number; persisted: boolean } | null> {
  try {
    if (!navigator.storage?.estimate) return null;
    const est = await navigator.storage.estimate();
    return { usage: est.usage ?? 0, quota: est.quota ?? 0, persisted: await isStoragePersisted() };
  } catch { return null; }
}

export function wasOfflineReady(): boolean { return offlineReady; }
