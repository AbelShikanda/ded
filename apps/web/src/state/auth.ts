import { create } from 'zustand';
import { DEFAULT_USER_PREFERENCES, mergePreferences, type AIPrefs, type UserPreferences } from '@ded/shared';
import { api, ApiError, detectMode, type AppMode, type ServerUser } from '../api/client';
import { db, deleteSetting, getSetting, nowIso, setSetting, type LocalUserRecord } from '../lib/db';
import { createPasswordHash, createPinVerifier, randomHex, verifyPasswordHash, verifyPinVerifier } from '../lib/crypto';
import { mergePreferencesPatch } from '../lib/preferences';
import { getAllOwnedRaw, saveRecord, stripStoredFields } from '../lib/records';
import { SYNCABLE_ENTITIES } from '@ded/shared';

const LOCAL_LAST_KEY = 'ded_local_last_user';
const SERVER_SESSION_KEY = 'ded_server_session_v1';
const THEME_KEY = 'ded_theme_cache';

export type AuthStatus = 'booting' | 'unauthenticated' | 'locked' | 'authenticated';
export interface AuthUser { id: string; name: string; email: string; emailVerified: boolean; mfaEnabled: boolean; hasPin: boolean; createdAt: string; }
export interface PinMeta { salt: string; hash: string; length: number; }
export interface DevLink { token?: string; url?: string; }
interface CachedServerSession { user: AuthUser; preferences: UserPreferences; profile: Record<string, any>; cachedAt: string; }

function writeServerSessionCache(user: AuthUser, preferences: UserPreferences, profile: Record<string, any>) {
  try { localStorage.setItem(SERVER_SESSION_KEY, JSON.stringify({ user, preferences, profile: profile ?? {}, cachedAt: nowIso() })); } catch { /* ignore */ }
}
function readServerSessionCache(): CachedServerSession | null {
  try {
    const raw = localStorage.getItem(SERVER_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedServerSession;
    if (!parsed?.user?.id || !parsed?.user?.email) return null;
    return parsed;
  } catch { return null; }
}
function clearServerSessionCache() {
  try { localStorage.removeItem(SERVER_SESSION_KEY); } catch { /* ignore */ }
}

interface AuthState {
  mode: AppMode;
  status: AuthStatus;
  user: AuthUser | null;
  preferences: UserPreferences;
  profile: Record<string, any>;
  error: string | null;
  notice: string | null;
  mfaChallenge: string | null;
  devVerify: DevLink | null;
  devReset: DevLink | null;
  pinMeta: PinMeta | null;
  boot: () => Promise<void>;
  clearError: () => void;
  setNotice: (n: string | null) => void;
  login: (email: string, password: string) => Promise<{ mfaRequired: boolean }>;
  register: (name: string, email: string, password: string) => Promise<void>;
  verifyMfa: (code: string) => Promise<void>;
  cancelMfa: () => void;
  verifyEmailToken: (token: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  forgotPassword: (email: string) => Promise<void>;
  resetPassword: (token: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
  lock: () => void;
  unlock: (pin: string) => Promise<void>;
  updatePreferences: (patch: any) => Promise<UserPreferences>;
  saveProfile: (patch: Record<string, any>) => Promise<void>;
  updateName: (name: string) => Promise<void>;
  setPin: (pin: string) => Promise<void>;
  changePin: (currentPin: string, newPin: string) => Promise<void>;
  removePin: (password: string) => Promise<void>;
  refreshUser: () => Promise<void>;
  exportLocalData: () => Promise<Record<string, unknown>>;
  deleteLocalAccount: (password: string) => Promise<void>;
}

function applyTheme(theme: UserPreferences['theme']) {
  try {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(THEME_KEY, theme);
  } catch { /* ignore */ }
}

function serverUserToAuth(u: ServerUser): AuthUser {
  return { id: u.id, name: u.name, email: u.email, emailVerified: u.emailVerified, mfaEnabled: u.mfaEnabled, hasPin: u.hasPin, createdAt: u.createdAt };
}

async function readPinMeta(ownerId: string): Promise<PinMeta | null> {
  const meta = await getSetting<PinMeta>(ownerId, 'pinMeta');
  if (!meta || !meta.salt || !meta.hash) return null;
  return meta;
}
async function writePinMeta(ownerId: string, pin: string): Promise<PinMeta> {
  const meta = await createPinMeta(pin);
  await setSetting(ownerId, 'pinMeta', meta);
  return meta;
}
async function createPinMeta(pin: string): Promise<PinMeta> {
  const verifier = await createPinVerifier(pin);
  const [salt, hash] = verifier.split(':');
  return { salt, hash, length: pin.length };
}

async function ensureLocalUserTables() {
  if (!db.isOpen()) await db.open();
}

function localUserToAuth(u: LocalUserRecord): AuthUser {
  return { id: u.id, name: u.name, email: u.email, emailVerified: true, mfaEnabled: false, hasPin: Boolean(u.pinVerifier), createdAt: u.createdAt };
}

export const useAuthStore = create<AuthState>((set, get) => {
  async function completeSession(user: ServerUser, prefs: UserPreferences, profile: Record<string, any>) {
    const authUser = serverUserToAuth(user);
    const effective = mergePreferences(prefs);
    const meta = await readPinMeta(authUser.id);
    applyTheme(effective.theme);
    writeServerSessionCache(authUser, effective, profile ?? {});
    set({
      user: authUser, preferences: effective, profile: profile ?? {}, mfaChallenge: null, error: null,
      pinMeta: meta, status: authUser.hasPin ? 'locked' : 'authenticated', mode: 'server',
    });
  }

  async function restoreOfflineServerSession(cached: CachedServerSession) {
    const effective = mergePreferences(cached.preferences);
    const meta = await readPinMeta(cached.user.id);
    applyTheme(effective.theme);
    set({
      mode: 'server', user: cached.user, preferences: effective, profile: cached.profile ?? {},
      pinMeta: meta, status: cached.user.hasPin ? 'locked' : 'authenticated', error: null, mfaChallenge: null,
    });
  }

  function syncServerSessionCache() {
    const state = get();
    if (state.mode !== 'server' || !state.user) return;
    writeServerSessionCache(state.user, state.preferences, state.profile);
  }

  async function completeLocalSession(record: LocalUserRecord, prefsInput: unknown, profile: Record<string, any>) {
    const effective = mergePreferences(prefsInput);
    const authUser = localUserToAuth(record);
    let meta = await readPinMeta(authUser.id);
    if (authUser.hasPin && !meta && record.pinVerifier) {
      const [salt, hash] = record.pinVerifier.split(':');
      meta = { salt, hash, length: record.pinLength ?? 4 };
      await setSetting(authUser.id, 'pinMeta', meta);
    }
    try { localStorage.setItem(LOCAL_LAST_KEY, authUser.id); } catch { /* ignore */ }
    applyTheme(effective.theme);
    set({
      user: authUser, preferences: effective, profile: profile ?? {}, mfaChallenge: null, error: null,
      pinMeta: meta, status: authUser.hasPin ? 'locked' : 'authenticated', mode: 'local',
    });
  }

  return {
    mode: 'local', status: 'booting', user: null, preferences: structuredClone(DEFAULT_USER_PREFERENCES), profile: {},
    error: null, notice: null, mfaChallenge: null, devVerify: null, devReset: null, pinMeta: null,

    boot: async () => {
      const mode = await detectMode();
      set({ mode, error: null });
      if (mode === 'server') {
        try {
          const res = await api.auth.me();
          await completeSession(res.user, res.preferences, res.profile ?? {});
          return;
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            clearServerSessionCache();
            applyTheme('midnight');
            set({ status: 'unauthenticated', user: null, preferences: structuredClone(DEFAULT_USER_PREFERENCES), profile: {}, pinMeta: null });
            return;
          }
          // Server detected but unreachable right now — restore the last verified session snapshot if present.
          const cached = readServerSessionCache();
          if (cached) { await restoreOfflineServerSession(cached); return; }
          applyTheme('midnight');
          set({ status: 'unauthenticated', user: null, error: err instanceof Error ? err.message : 'Unable to reach the server' });
          return;
        }
      }
      // No server reachable. If this device previously signed in to a server account, keep the
      // cached app shell/data available offline (sync re-validates the session when back online).
      const cachedServer = readServerSessionCache();
      if (cachedServer) { await restoreOfflineServerSession(cachedServer); return; }
      // Local mode
      await ensureLocalUserTables();
      try {
        const lastId = localStorage.getItem(LOCAL_LAST_KEY);
        if (lastId) {
          const record = await db.local_users.get(lastId);
          if (record) {
            const prefs = await getSetting(record.id, 'preferences');
            const profile = await getSetting<Record<string, any>>(record.id, 'profile');
            await completeLocalSession(record, prefs, profile ?? {});
            return;
          }
        }
      } catch { /* ignore */ }
      applyTheme('midnight');
      set({ status: 'unauthenticated', user: null, preferences: structuredClone(DEFAULT_USER_PREFERENCES), profile: {}, pinMeta: null });
    },

    clearError: () => set({ error: null }),
    setNotice: (notice) => set({ notice }),

    login: async (email, password) => {
      set({ error: null });
      let mode = get().mode;
      if (mode === 'local') {
        mode = await detectMode();
        if (mode === 'server') set({ mode });
      }
      const normalizedEmail = email.trim().toLowerCase();
      if (mode === 'local') {
        await ensureLocalUserTables();
        const record = await db.local_users.where('email').equals(normalizedEmail).first();
        if (!record || !(await verifyPasswordHash(password, record.passwordHash))) {
          throw new ApiError(401, 'invalid_credentials', 'Invalid email or password.');
        }
        const prefs = await getSetting(record.id, 'preferences');
        const profile = await getSetting<Record<string, any>>(record.id, 'profile');
        await completeLocalSession(record, prefs, profile ?? {});
        return { mfaRequired: false };
      }
      const res = await api.auth.login({ email: normalizedEmail, password, deviceName: deviceLabel() });
      if ('mfaRequired' in res && res.mfaRequired) {
        set({ mfaChallenge: res.challenge });
        return { mfaRequired: true };
      }
      const ok = res as any;
      if (ok.devVerifyToken || ok.devVerifyUrl) set({ devVerify: { token: ok.devVerifyToken, url: ok.devVerifyUrl } });
      await completeSession(ok.user, ok.preferences, {});
      return { mfaRequired: false };
    },

    register: async (name, email, password) => {
      set({ error: null });
      const mode = get().mode;
      const normalizedEmail = email.trim().toLowerCase();
      if (mode === 'local') {
        await ensureLocalUserTables();
        const existing = await db.local_users.where('email').equals(normalizedEmail).first();
        if (existing) throw new ApiError(409, 'email_taken', 'An account with this email already exists on this device.');
        const id = `usr_${randomHex(8)}`;
        const record: LocalUserRecord = {
          id, name: name.trim(), email: normalizedEmail, passwordHash: await createPasswordHash(password), createdAt: nowIso(),
        };
        await db.local_users.put(record);
        await setSetting(id, 'preferences', structuredClone(DEFAULT_USER_PREFERENCES));
        await setSetting(id, 'profile', {});
        await completeLocalSession(record, null, {});
        return;
      }
      const res = await api.auth.register({ name: name.trim(), email: normalizedEmail, password, deviceName: deviceLabel() });
      if (res.devVerifyToken || res.devVerifyUrl) set({ devVerify: { token: res.devVerifyToken, url: res.devVerifyUrl } });
      await completeSession(res.user, res.preferences, {});
    },

    verifyMfa: async (code) => {
      const challenge = get().mfaChallenge;
      if (!challenge) throw new ApiError(400, 'no_challenge', 'No active verification challenge. Please sign in again.');
      const res = await api.auth.loginMfa({ challenge, code: code.trim(), deviceName: deviceLabel() });
      await completeSession(res.user, res.preferences, {});
    },
    cancelMfa: () => set({ mfaChallenge: null }),

    verifyEmailToken: async (token) => {
      await api.auth.verifyEmail(token);
      const u = get().user;
      if (u) set({ user: { ...u, emailVerified: true }, notice: 'Your email address is verified.' });
    },

    resendVerification: async () => {
      if (get().mode !== 'server') return;
      const res = await api.auth.resendVerification();
      if (res.alreadyVerified) {
        const u = get().user; if (u) set({ user: { ...u, emailVerified: true } });
        set({ notice: 'Your email address is already verified.' });
        return;
      }
      set({ devVerify: res.devVerifyToken || res.devVerifyUrl ? { token: res.devVerifyToken, url: res.devVerifyUrl } : null, notice: 'Verification email sent. Check your inbox.' });
    },

    forgotPassword: async (email) => {
      if (get().mode !== 'server') throw new ApiError(400, 'local_mode', 'Password recovery by email is only available when connected to the server. In local mode, your data lives on this device only.');
      const res = await api.auth.forgotPassword(email.trim().toLowerCase());
      set({ devReset: res.devResetToken || res.devResetUrl ? { token: res.devResetToken, url: res.devResetUrl } : null, notice: 'If an account exists for that address, a reset link has been sent.' });
    },

    resetPassword: async (token, password) => {
      await api.auth.resetPassword(token, password);
      set({ devReset: null, notice: 'Password updated. You can now sign in.' });
    },

    logout: async () => {
      const { mode } = get();
      if (mode === 'server') { try { await api.auth.logout(); } catch { /* ignore */ } clearServerSessionCache(); }
      else { try { localStorage.removeItem(LOCAL_LAST_KEY); } catch { /* ignore */ } }
      applyTheme('midnight');
      set({ status: 'unauthenticated', user: null, preferences: structuredClone(DEFAULT_USER_PREFERENCES), profile: {}, pinMeta: null, mfaChallenge: null, error: null });
    },

    logoutAll: async () => {
      if (get().mode === 'server') { try { await api.auth.logoutAll(); } catch { /* ignore */ } clearServerSessionCache(); }
      await get().logout();
    },

    lock: () => { if (get().user?.hasPin) set({ status: 'locked' }); },

    unlock: async (pin) => {
      const { user, mode, pinMeta } = get();
      if (!user) throw new ApiError(401, 'not_authenticated', 'Not signed in.');
      if (!user.hasPin) { set({ status: 'authenticated' }); return; }
      if (mode === 'server') {
        let verifiedOnline = false;
        if (navigator.onLine) {
          try {
            const res = await api.auth.verifyPin(pin);
            if (res.valid) verifiedOnline = true;
            else throw new ApiError(401, 'invalid_pin', 'Incorrect PIN.');
          } catch (err) {
            if (!(err instanceof ApiError) || err.code !== 'network_error') throw err;
          }
        }
        if (!verifiedOnline) {
          if (!pinMeta) throw new ApiError(400, 'offline_pin_unavailable', 'Connect to the internet to verify your PIN on this device for the first time.');
          const ok = await verifyPinVerifier(pin, `${pinMeta.salt}:${pinMeta.hash}`);
          if (!ok) throw new ApiError(401, 'invalid_pin', 'Incorrect PIN.');
        }
      } else {
        const record = await db.local_users.get(user.id);
        if (!record?.pinVerifier) { set({ status: 'authenticated' }); return; }
        const ok = await verifyPinVerifier(pin, record.pinVerifier);
        if (!ok) throw new ApiError(401, 'invalid_pin', 'Incorrect PIN.');
      }
      set({ status: 'authenticated' });
    },

    updatePreferences: async (patch) => {
      const { user, mode } = get();
      const next = mergePreferencesPatch(get().preferences, patch);
      applyTheme(next.theme);
      set({ preferences: next });
      if (user) {
        if (mode === 'local') {
          await setSetting(user.id, 'preferences', next);
        } else {
          await setSetting(user.id, 'preferences', next);
          await setSetting(user.id, 'prefsDirty', true);
          syncServerSessionCache();
          window.dispatchEvent(new Event('ded:prefs-dirty'));
        }
      }
      return next;
    },

    saveProfile: async (patch) => {
      const { user, mode } = get();
      const next = { ...get().profile, ...patch };
      set({ profile: next });
      if (!user) return;
      if (mode === 'local') { await setSetting(user.id, 'profile', next); return; }
      await setSetting(user.id, 'profile', next);
      syncServerSessionCache();
      try {
        await api.account.saveProfile(next);
        await setSetting(user.id, 'profileDirty', false);
      } catch {
        await setSetting(user.id, 'profileDirty', true);
      }
    },

    updateName: async (name) => {
      const { user, mode } = get();
      if (!user) return;
      const clean = name.trim();
      if (!clean) throw new ApiError(400, 'invalid_name', 'Name cannot be empty.');
      if (mode === 'server') {
        const res = await api.account.updateName(clean);
        set({ user: { ...user, name: res.user.name } });
        syncServerSessionCache();
      } else {
        const record = await db.local_users.get(user.id);
        if (record) await db.local_users.put({ ...record, name: clean });
        set({ user: { ...user, name: clean } });
      }
    },

    setPin: async (pin) => {
      const { user, mode } = get();
      if (!user) return;
      if (mode === 'server') await api.auth.setPin(pin);
      else {
        const record = await db.local_users.get(user.id);
        if (!record) throw new ApiError(404, 'not_found', 'Account not found on this device.');
        await db.local_users.put({ ...record, pinVerifier: await createPinVerifier(pin), pinLength: pin.length });
      }
      const meta = await writePinMeta(user.id, pin);
      set({ user: { ...user, hasPin: true }, pinMeta: meta, notice: 'PIN lock enabled on this device.' });
      syncServerSessionCache();
    },

    changePin: async (currentPin, newPin) => {
      const { user, mode } = get();
      if (!user) return;
      if (mode === 'server') {
        await api.auth.changePin(currentPin, newPin);
        const meta = await writePinMeta(user.id, newPin);
        set({ pinMeta: meta, notice: 'PIN updated on this device.' });
      } else {
        const record = await db.local_users.get(user.id);
        if (!record?.pinVerifier || !(await verifyPinVerifier(currentPin, record.pinVerifier))) {
          throw new ApiError(401, 'invalid_pin', 'Current PIN is incorrect.');
        }
        await db.local_users.put({ ...record, pinVerifier: await createPinVerifier(newPin), pinLength: newPin.length });
        const meta = await writePinMeta(user.id, newPin);
        set({ pinMeta: meta, notice: 'PIN updated.' });
      }
    },

    removePin: async (password) => {
      const { user, mode } = get();
      if (!user) return;
      if (mode === 'server') {
        await api.auth.removePin(password);
      } else {
        const record = await db.local_users.get(user.id);
        if (!record || !(await verifyPasswordHash(password, record.passwordHash))) {
          throw new ApiError(401, 'invalid_credentials', 'Password is incorrect.');
        }
        await db.local_users.put({ ...record, pinVerifier: null, pinLength: null });
      }
      await deleteSetting(user.id, 'pinMeta');
      set({ user: { ...user, hasPin: false }, pinMeta: null, notice: 'PIN lock removed from this device.' });
      syncServerSessionCache();
    },

    refreshUser: async () => {
      const { user, mode } = get();
      if (!user) return;
      if (mode === 'server') {
        try {
          const res = await api.auth.me();
          set({ user: serverUserToAuth(res.user), profile: res.profile ?? get().profile });
          syncServerSessionCache();
        } catch { /* ignore */ }
      } else {
        const record = await db.local_users.get(user.id);
        if (record) set({ user: localUserToAuth(record) });
      }
    },

    exportLocalData: async () => {
      const { user } = get();
      if (!user) return {};
      const data: Record<string, unknown[]> = {};
      for (const entity of SYNCABLE_ENTITIES) {
        const rows = await getAllOwnedRaw(entity, user.id);
        data[entity] = rows.map((row) => stripStoredFields(entity, row));
      }
      return {
        format: 'digital-executive-diary-export',
        formatVersion: 1,
        exportedAt: nowIso(),
        user: { id: user.id, name: user.name, email: user.email },
        preferences: get().preferences,
        profile: get().profile,
        data,
        notifications: await db.notifications.where('ownerId').equals(user.id).toArray(),
      };
    },

    deleteLocalAccount: async (password) => {
      const { user, mode } = get();
      if (!user) return;
      if (mode === 'server') {
        await api.account.deleteAccount(password);
        await get().logout();
        return;
      }
      const record = await db.local_users.get(user.id);
      if (!record || !(await verifyPasswordHash(password, record.passwordHash))) {
        throw new ApiError(401, 'invalid_credentials', 'Password is incorrect.');
      }
      await ensureLocalUserTables();
      await db.transaction('rw', db.tables, async () => {
        for (const table of db.tables) {
          if (table.name === 'local_users') { await table.delete(user.id); continue; }
          if (table.name === 'sync_state') continue;
          await table.filter((row: any) => row?.ownerId === user.id).delete();
        }
      });
      try { localStorage.removeItem(LOCAL_LAST_KEY); } catch { /* ignore */ }
      applyTheme('midnight');
      set({ status: 'unauthenticated', user: null, preferences: structuredClone(DEFAULT_USER_PREFERENCES), profile: {}, pinMeta: null });
    },
  };
});

function deviceLabel(): string {
  const ua = navigator.userAgent;
  const platform = (navigator as any).userAgentData?.platform || (/(iPhone|iPad|Android|Mac|Windows|Linux)/.exec(ua)?.[1] ?? 'Device');
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) && !/Chrome/.test(ua) ? 'Safari' : /Firefox\//.test(ua) ? 'Firefox' : 'Browser';
  return `${browser} on ${platform}`.slice(0, 80);
}

/** Remove unused import warning helper for saveRecord etc. (kept for potential future local seeding). */
void saveRecord;
