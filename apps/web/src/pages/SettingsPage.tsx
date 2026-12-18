import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  User, Palette, BookOpen, Bell, AlarmClock, Sparkles, ShieldCheck, RefreshCw, Database, Plus, Trash2, Pencil, Check, KeyRound, Smartphone, Loader2, Download, Upload, AlertTriangle, Lock, Eye, EyeOff, CircleHelp, Plug,
} from 'lucide-react';
import { AI_CAPABILITIES, AI_PROVIDER_CATALOG, type AIProviderPublic, type AIProviderType, type AIPrefs, type DiaryPrefs, type NotificationPrefs, type Reminder, type ReminderCategory, type UserPreferences } from '@ded/shared';
import { useAuthStore } from '../state/auth';
import { useDataStore } from '../state/data';
import { useSyncStore } from '../state/sync';
import { useAiStatus } from '../hooks/useAi';
import { api, ApiError, triggerBlobDownload, type SessionInfo, type SecurityEvent } from '../api/client';
import { syncNow, resolveConflict, resetSyncCursor, loadConflicts } from '../lib/sync';
import { saveRecord, getAllOwnedRaw } from '../lib/records';
import { newId } from '../lib/ids';
import { nowIso } from '../lib/db';
import { datetimeLocalToISO, formatDateTime, formatRelativeTime, humanRecurrence, isoToDatetimeLocal, todayStr } from '../lib/dates';
import { requestBrowserNotifications, clearNotificationsForLinked } from '../lib/notifications';
import { Modal, ConfirmDialog, EmptyState, toast } from '../components/ui';
import { PwaPanel } from '../components/PwaPanel';
import { parseBackupJson, normalizeBackupRecords, type BackupPayload, type NormalizedBackup } from '../lib/backupFormat';
import { restoreBackup } from '../lib/backup';
import { titleCase } from '../lib/format';
import type { Recurrence } from '@ded/shared';

type TabKey = 'account' | 'appearance' | 'diary' | 'notifications' | 'reminders' | 'ai' | 'security' | 'sync' | 'app' | 'data';
const TABS: { key: TabKey; label: string; icon: JSX.Element }[] = [
  { key: 'account', label: 'Account', icon: <User size={15} /> }, { key: 'appearance', label: 'Appearance', icon: <Palette size={15} /> }, { key: 'diary', label: 'Diary', icon: <BookOpen size={15} /> },
  { key: 'notifications', label: 'Notifications', icon: <Bell size={15} /> }, { key: 'reminders', label: 'Reminders', icon: <AlarmClock size={15} /> }, { key: 'ai', label: 'AI Assistant', icon: <Sparkles size={15} /> },
  { key: 'security', label: 'Security', icon: <ShieldCheck size={15} /> }, { key: 'sync', label: 'Sync', icon: <RefreshCw size={15} /> }, { key: 'app', label: 'App & Offline', icon: <Smartphone size={15} /> }, { key: 'data', label: 'Data & Privacy', icon: <Database size={15} /> },
];
const THEMES: { id: UserPreferences['theme']; label: string; desc: string; bg: string; accent: string; ink: string }[] = [
  { id: 'midnight', label: 'Midnight', desc: 'Deep navy with warm gold', bg: 'linear-gradient(135deg,#0d1424,#1b2742)', accent: '#d9b36c', ink: '#f2ede1' },
  { id: 'obsidian', label: 'Obsidian', desc: 'Near-black with silver', bg: 'linear-gradient(135deg,#090a0c,#1c1e22)', accent: '#c9ced6', ink: '#f1f2f4' },
  { id: 'executive', label: 'Executive', desc: 'Charcoal with emerald', bg: 'linear-gradient(135deg,#121a18,#22332d)', accent: '#7fc7a6', ink: '#eef4f0' },
  { id: 'leather', label: 'Leather', desc: 'Warm brown with brass', bg: 'linear-gradient(135deg,#2a1a12,#4a2e1f)', accent: '#e0b072', ink: '#f8ecdc' },
  { id: 'paper', label: 'Paper', desc: 'Light ivory with ink blue', bg: 'linear-gradient(135deg,#f4efe4,#e8dfcd)', accent: '#2e5b8f', ink: '#2b2a26' },
];
const CATEGORY_LABELS: Record<string, string> = { diary: 'Diary prompts', planning: 'Daily planning', reflection: 'Evening reflection', weekly_review: 'Weekly review', monthly_review: 'Monthly review', task: 'Task due reminders', commitment: 'Commitment follow-ups', goal: 'Goal check-ins', custom: 'Custom reminders' };
const REMINDER_CATS: ReminderCategory[] = ['planning', 'reflection', 'weekly_review', 'monthly_review', 'diary', 'task', 'commitment', 'goal', 'custom'];

function ToggleRow({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="row between top" style={{ gap: 12, padding: '9px 0', borderBottom: '1px solid var(--border)' }}>
      <div className="grow"><div className="small" style={{ fontWeight: 600 }}>{label}</div>{hint && <div className="tiny faint" style={{ marginTop: 2 }}>{hint}</div>}</div>
      <label className="check" style={{ marginTop: 2 }}><input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-label={label} /></label>
    </div>
  );
}

function ReminderModal({ reminder, onClose }: { reminder: Reminder | null; onClose: () => void }) {
  const user = useAuthStore((s) => s.user)!;
  const [title, setTitle] = useState(reminder?.title ?? '');
  const [note, setNote] = useState(reminder?.note ?? '');
  const [when, setWhen] = useState(() => { if (reminder) return isoToDatetimeLocal(reminder.remindAt); const d = new Date(); d.setMinutes(0, 0, 0); d.setHours(d.getHours() + 1); return isoToDatetimeLocal(d.toISOString()); });
  const [category, setCategory] = useState<ReminderCategory>(reminder?.category ?? 'custom');
  const [freq, setFreq] = useState<'' | Recurrence['freq']>(reminder?.recurrence?.freq ?? '');
  const [interval, setIntervalVal] = useState(reminder?.recurrence?.interval ?? 1);
  const [enabled, setEnabled] = useState(reminder?.enabled ?? true);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!title.trim()) { toast('Give the reminder a title.', 'warning'); return; }
    if (!when) { toast('Choose a date and time.', 'warning'); return; }
    const iso = datetimeLocalToISO(when);
    if (Number.isNaN(new Date(iso).getTime())) { toast('Invalid date/time.', 'warning'); return; }
    setSaving(true);
    try {
      const now = nowIso();
      const record: Reminder = reminder ? { ...reminder, title: title.trim(), note, remindAt: iso, category, enabled, recurrence: freq ? { freq, interval: Math.max(1, interval || 1), until: null } : null, updatedAt: now }
        : { id: newId('rem'), createdAt: now, updatedAt: now, deletedAt: null, title: title.trim(), note, remindAt: iso, recurrence: freq ? { freq, interval: Math.max(1, interval || 1), until: null } : null, category, linkedId: null, enabled, lastFiredAt: null };
      await saveRecord('reminders', record as any, user.id);
      if (reminder && (!enabled || iso !== reminder.remindAt)) await clearNotificationsForLinked(user.id, 'reminder', reminder.id);
      toast(reminder ? 'Reminder updated.' : 'Reminder created.', 'success'); onClose();
    } catch (e: any) { toast(e?.message ?? 'Could not save reminder.', 'danger'); } finally { setSaving(false); }
  };
  return (
    <Modal title={reminder ? 'Edit reminder' : 'New reminder'} onClose={onClose} footer={<><button className="btn" onClick={onClose} disabled={saving}>Cancel</button><button className="btn btn-primary" onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : reminder ? 'Save reminder' : 'Create reminder'}</button></>}>
      <div className="form-grid">
        <div className="field span-2"><label htmlFor="rem-title">Title</label><input id="rem-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Review tomorrow’s priorities" autoFocus /></div>
        <div className="field"><label htmlFor="rem-when">Date & time</label><input id="rem-when" type="datetime-local" className="input" value={when} onChange={(e) => setWhen(e.target.value)} /></div>
        <div className="field"><label htmlFor="rem-cat">Category</label><select id="rem-cat" className="input" value={category} onChange={(e) => setCategory(e.target.value as ReminderCategory)}>{REMINDER_CATS.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c] ?? c}</option>)}</select></div>
        <div className="field"><label htmlFor="rem-freq">Repeat</label><select id="rem-freq" className="input" value={freq} onChange={(e) => setFreq(e.target.value as any)}><option value="">Does not repeat</option>{['daily', 'weekdays', 'weekly', 'monthly', 'yearly'].map((f) => <option key={f} value={f}>{f[0].toUpperCase() + f.slice(1)}</option>)}</select></div>
        {freq && <div className="field"><label htmlFor="rem-int">Every N {freq === 'daily' ? 'day(s)' : freq === 'weekly' ? 'week(s)' : freq === 'monthly' ? 'month(s)' : freq === 'yearly' ? 'year(s)' : 'day(s)'}</label><input id="rem-int" type="number" min={1} className="input" value={interval} onChange={(e) => setIntervalVal(Number(e.target.value) || 1)} /></div>}
        <div className="field span-2"><label htmlFor="rem-note">Note (optional)</label><textarea id="rem-note" className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <div className="field span-2"><label className="row small" style={{ gap: 8, cursor: 'pointer' }}><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Enabled</label><div className="hint" style={{ marginTop: 4 }}>Reminders appear in the notification bell while the app is open; browser notifications are used if you enable them in the Notifications tab.</div></div>
      </div>
    </Modal>
  );
}

function ProviderModal({ provider, onClose, onSaved }: { provider: AIProviderPublic | null; onClose: () => void; onSaved: () => void }) {
  const [providerType, setProviderType] = useState<AIProviderType>(provider?.provider ?? 'openai');
  const [label, setLabel] = useState(provider?.label ?? AI_PROVIDER_CATALOG[0].label);
  const [model, setModel] = useState(provider?.model ?? AI_PROVIDER_CATALOG[0].defaultModel);
  const [baseUrl, setBaseUrl] = useState(provider?.baseUrl ?? AI_PROVIDER_CATALOG[0].defaultBaseUrl);
  const [apiKey, setApiKey] = useState('');
  const [enabled, setEnabled] = useState(provider?.enabled ?? true);
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const catalog = AI_PROVIDER_CATALOG.find((c) => c.id === providerType) ?? AI_PROVIDER_CATALOG[0];
  const changeType = (pt: AIProviderType) => { const c = AI_PROVIDER_CATALOG.find((x) => x.id === pt)!; setProviderType(pt); setLabel(c.label); setModel(c.defaultModel); setBaseUrl(c.defaultBaseUrl); };
  const save = async () => {
    if (!model.trim()) { toast('Enter a model name.', 'warning'); return; }
    if (catalog.requiresKey && !provider?.hasKey && !apiKey.trim()) { toast(`${catalog.label} requires an API key.`, 'warning'); return; }
    setSaving(true);
    try {
      await api.ai.saveProvider({ id: provider?.id, provider: providerType, label: label.trim() || catalog.label, model: model.trim(), baseUrl: baseUrl.trim() || catalog.defaultBaseUrl, apiKey: apiKey.trim() || undefined, enabled });
      window.dispatchEvent(new Event('ded:ai-changed')); toast(provider ? 'Provider updated.' : 'Provider added.', 'success'); onSaved(); onClose();
    } catch (e: any) { toast(e instanceof ApiError ? e.message : 'Could not save provider.', 'danger'); } finally { setSaving(false); }
  };
  return (
    <Modal wide title={provider ? `Edit ${provider.label}` : 'Add AI provider'} onClose={onClose} footer={<><button className="btn" onClick={onClose} disabled={saving}>Cancel</button><button className="btn btn-primary" onClick={() => void save()} disabled={saving}>{saving ? 'Saving…' : provider ? 'Save provider' : 'Add provider'}</button></>}>
      <div className="form-grid">
        <div className="field span-2"><label htmlFor="prov-type">Provider</label><select id="prov-type" className="input" value={providerType} onChange={(e) => changeType(e.target.value as AIProviderType)} disabled={!!provider}>{AI_PROVIDER_CATALOG.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select><div className="hint" style={{ marginTop: 5 }}>{catalog.description} {catalog.docsHint}</div></div>
        <div className="field"><label htmlFor="prov-label">Display name</label><input id="prov-label" className="input" value={label} onChange={(e) => setLabel(e.target.value)} /></div>
        <div className="field"><label htmlFor="prov-model">Model</label><input id="prov-model" className="input" value={model} onChange={(e) => setModel(e.target.value)} list="prov-models" /><datalist id="prov-models">{catalog.suggestedModels.map((m) => <option key={m} value={m} />)}</datalist></div>
        <div className="field span-2"><label htmlFor="prov-url">Base URL</label><input id="prov-url" className="input" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder={catalog.defaultBaseUrl} /><div className="hint" style={{ marginTop: 4 }}>Examples: {catalog.suggestedModels.slice(0, 3).join(', ')}. For a local server use e.g. http://localhost:11434/v1 (Ollama) or your OpenCode server URL.</div></div>
        <div className="field span-2">
          <label htmlFor="prov-key">API key {provider?.hasKey ? `(saved: ${provider.maskedKey || '••••'})` : catalog.requiresKey ? '(required)' : '(optional for local endpoints)'}</label>
          <div className="row" style={{ gap: 6 }}><input id="prov-key" className="input" type={showKey ? 'text' : 'password'} value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={provider?.hasKey ? 'Leave blank to keep the current key' : catalog.requiresKey ? 'Enter your API key' : 'Optional API key'} autoComplete="off" /><button type="button" className="icon-btn" onClick={() => setShowKey((v) => !v)} title={showKey ? 'Hide key' : 'Show key'}>{showKey ? <EyeOff size={15} /> : <Eye size={15} />}</button></div>
          <div className="hint" style={{ marginTop: 5 }}>Keys are encrypted at rest on the server and never returned to the browser after saving.</div>
        </div>
        <div className="field span-2"><label className="row small" style={{ gap: 8, cursor: 'pointer' }}><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Enabled for use</label></div>
      </div>
    </Modal>
  );
}

export function SettingsPage() {
  const auth = useAuthStore();
  const { user, mode, preferences: prefs, profile, updatePreferences, saveProfile, updateName, refreshUser, logout, logoutAll, setPin, changePin, removePin, exportLocalData, deleteLocalAccount } = auth;
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab') as TabKey | null;
  const tab: TabKey = TABS.some((t) => t.key === tabParam) ? (tabParam as TabKey) : 'account';
  const setTab = (k: TabKey) => setSearchParams(k === 'account' ? {} : { tab: k }, { replace: true });
  const store = useDataStore();
  const sync = useSyncStore();
  const ai = useAiStatus();
  const templates = useMemo(() => store.templates.filter((t) => t.ownerId === user!.id && !t.deletedAt), [store.templates, user!.id]);
  const reminders = useMemo(() => store.reminders.filter((r) => r.ownerId === user!.id && !r.deletedAt).sort((a, b) => a.remindAt.localeCompare(b.remindAt)), [store.reminders, user!.id]);
  const [confirmLogoutAll, setConfirmLogoutAll] = useState(false);

  const updatePrefs = useCallback(async (patch: Partial<UserPreferences> | Record<string, any>) => { try { await updatePreferences(patch); } catch (e: any) { toast(e?.message ?? 'Could not save preferences.', 'danger'); } }, [updatePreferences]);

  // ---- Account form ----
  const [name, setName] = useState(user?.name ?? '');
  const [profileForm, setProfileForm] = useState(() => ({ occupation: String(profile?.occupation ?? ''), organization: String(profile?.organization ?? ''), location: String(profile?.location ?? ''), timezone: String(profile?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? ''), bio: String(profile?.bio ?? '') }));
  const [savingProfile, setSavingProfile] = useState(false);
  useEffect(() => { setName(user?.name ?? ''); }, [user?.name]);
  useEffect(() => { setProfileForm({ occupation: String(profile?.occupation ?? ''), organization: String(profile?.organization ?? ''), location: String(profile?.location ?? ''), timezone: String(profile?.timezone ?? ''), bio: String(profile?.bio ?? '') }); }, [profile]);
  const saveName = async () => { if (!name.trim()) { toast('Name cannot be empty.', 'warning'); return; } try { await updateName(name.trim()); toast('Name updated.', 'success'); } catch (e: any) { toast(e?.message ?? 'Could not update name.', 'danger'); } };
  const saveProfileForm = async () => { setSavingProfile(true); try { await saveProfile(profileForm); toast('Profile saved.', 'success'); } catch (e: any) { toast(e?.message ?? 'Could not save profile.', 'danger'); } finally { setSavingProfile(false); } };

  // ---- Reminders ----
  const [remEditing, setRemEditing] = useState<Reminder | null | undefined>(undefined);
  const [remDelete, setRemDelete] = useState<Reminder | null>(null);
  const toggleReminder = async (r: Reminder, enabled: boolean) => { await saveRecord('reminders', { ...r, enabled, updatedAt: nowIso() } as any, user!.id); if (!enabled) await clearNotificationsForLinked(user!.id, 'reminder', r.id); };
  const deleteReminder = async () => { const r = remDelete; setRemDelete(null); if (!r) return; await saveRecord('reminders', { ...r, deletedAt: nowIso() } as any, user!.id); await clearNotificationsForLinked(user!.id, 'reminder', r.id); toast('Reminder deleted.', 'info'); };

  // ---- AI providers ----
  const [providers, setProviders] = useState<AIProviderPublic[]>([]);
  const [provLoading, setProvLoading] = useState(false);
  const [provEdit, setProvEdit] = useState<AIProviderPublic | null | undefined>(undefined);
  const [provDelete, setProvDelete] = useState<AIProviderPublic | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; message: string }>>({});
  const loadProviders = useCallback(async () => { if (mode !== 'server') { setProviders([]); return; } setProvLoading(true); try { const res = await api.ai.providers(); setProviders(res.providers); } catch { /* ignore */ } finally { setProvLoading(false); } }, [mode]);
  const testProvider = async (p: AIProviderPublic) => { setTestingId(p.id); try { const r = await api.ai.testProvider(p.id); setTestResults((t) => ({ ...t, [p.id]: { ok: r.ok, message: r.ok ? `Connected in ${r.latencyMs} ms${r.reply ? ` · “${r.reply.slice(0, 90)}”` : ''}` : (r.error ?? 'Connection failed') } })); toast(r.ok ? 'Provider connection succeeded.' : `Test failed: ${r.error ?? 'unknown error'}`, r.ok ? 'success' : 'danger', 6000); } catch (e: any) { const msg = e instanceof ApiError ? e.message : 'Test request failed'; setTestResults((t) => ({ ...t, [p.id]: { ok: false, message: msg } })); toast(msg, 'danger'); } finally { setTestingId(null); } };
  const deleteProvider = async () => { const p = provDelete; setProvDelete(null); if (!p) return; try { await api.ai.deleteProvider(p.id); toast('Provider removed.', 'info'); await loadProviders(); window.dispatchEvent(new Event('ded:ai-changed')); await ai.refresh(); } catch (e: any) { toast(e instanceof ApiError ? e.message : 'Could not delete provider.', 'danger'); } };

  // ---- Security ----
  const [pwCur, setPwCur] = useState(''); const [pwNew, setPwNew] = useState(''); const [pwConfirm, setPwConfirm] = useState(''); const [pwBusy, setPwBusy] = useState(false);
  const changePassword = async () => {
    if (pwNew.length < 10) { toast('New password must be at least 10 characters.', 'warning'); return; }
    if (pwNew !== pwConfirm) { toast('Passwords do not match.', 'warning'); return; }
    setPwBusy(true);
    try { await api.auth.changePassword(pwCur, pwNew); toast('Password changed. Other sessions were signed out.', 'success'); setPwCur(''); setPwNew(''); setPwConfirm(''); await refreshUser(); }
    catch (e: any) { toast(e instanceof ApiError ? e.message : 'Could not change password.', 'danger'); } finally { setPwBusy(false); }
  };
  const [pinCur, setPinCur] = useState(''); const [pinNew, setPinNew] = useState(''); const [pinConfirm, setPinConfirm] = useState(''); const [pinRemovePw, setPinRemovePw] = useState(''); const [pinBusy, setPinBusy] = useState(false);
  const doSetPin = async () => { if (!/^\d{4,8}$/.test(pinNew)) { toast('PIN must be 4–8 digits.', 'warning'); return; } if (pinNew !== pinConfirm) { toast('PINs do not match.', 'warning'); return; } setPinBusy(true); try { await setPin(pinNew); toast('PIN set. The app will lock after the auto-lock timeout and on manual lock.', 'success'); setPinNew(''); setPinConfirm(''); } catch (e: any) { toast(e?.message ?? 'Could not set PIN.', 'danger'); } finally { setPinBusy(false); } };
  const doChangePin = async () => { if (!/^\d{4,8}$/.test(pinNew)) { toast('New PIN must be 4–8 digits.', 'warning'); return; } if (pinNew !== pinConfirm) { toast('PINs do not match.', 'warning'); return; } setPinBusy(true); try { await changePin(pinCur, pinNew); toast('PIN changed.', 'success'); setPinCur(''); setPinNew(''); setPinConfirm(''); } catch (e: any) { toast(e?.message ?? 'Could not change PIN.', 'danger'); } finally { setPinBusy(false); } };
  const doRemovePin = async () => { if (!pinRemovePw) { toast('Enter your account password to remove the PIN.', 'warning'); return; } setPinBusy(true); try { await removePin(pinRemovePw); toast('PIN removed.', 'success'); setPinRemovePw(''); } catch (e: any) { toast(e?.message ?? 'Could not remove PIN.', 'danger'); } finally { setPinBusy(false); } };
  const [mfaSetup, setMfaSetup] = useState<{ secret: string; otpauthUri: string } | null>(null); const [mfaCode, setMfaCode] = useState(''); const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null); const [mfaBusy, setMfaBusy] = useState(false);
  const startMfa = async () => { setMfaBusy(true); try { const r = await api.auth.mfaSetup(); setMfaSetup(r); setRecoveryCodes(null); setMfaCode(''); } catch (e: any) { toast(e instanceof ApiError ? e.message : 'Could not start MFA setup.', 'danger'); } finally { setMfaBusy(false); } };
  const enableMfa = async () => { if (!mfaCode.trim()) return; setMfaBusy(true); try { const r = await api.auth.mfaEnable(mfaCode.trim()); setRecoveryCodes(r.recoveryCodes); setMfaSetup(null); setMfaCode(''); await refreshUser(); toast('Two-factor authentication enabled. Save your recovery codes now.', 'success'); } catch (e: any) { toast(e instanceof ApiError ? e.message : 'Invalid code.', 'danger'); } finally { setMfaBusy(false); } };
  const [mfaOffPw, setMfaOffPw] = useState(''); const [mfaOffCode, setMfaOffCode] = useState('');
  const disableMfa = async () => { setMfaBusy(true); try { await api.auth.mfaDisable(mfaOffPw, mfaOffCode.trim()); toast('Two-factor authentication disabled.', 'info'); setMfaOffPw(''); setMfaOffCode(''); await refreshUser(); } catch (e: any) { toast(e instanceof ApiError ? e.message : 'Could not disable MFA.', 'danger'); } finally { setMfaBusy(false); } };
  const [sessions, setSessions] = useState<SessionInfo[]>([]); const [events, setEvents] = useState<SecurityEvent[]>([]); const [secLoading, setSecLoading] = useState(false);
  const loadSecurity = useCallback(async () => { if (mode !== 'server' || tab !== 'security') return; setSecLoading(true); try { const [s, e] = await Promise.all([api.auth.sessions(), api.auth.securityEvents()]); setSessions(s.sessions); setEvents(e.events); } catch { /* ignore */ } finally { setSecLoading(false); } }, [mode, tab]);
  useEffect(() => { void loadSecurity(); }, [loadSecurity]);
  const revokeSession = async (id: string) => { try { await api.auth.revokeSession(id); toast('Session revoked.', 'info'); await loadSecurity(); } catch (e: any) { toast(e instanceof ApiError ? e.message : 'Could not revoke session.', 'danger'); } };
  const revokeOthers = async () => { try { await api.auth.revokeOtherSessions(); toast('Other sessions revoked.', 'info'); await loadSecurity(); } catch (e: any) { toast(e instanceof ApiError ? e.message : 'Could not revoke sessions.', 'danger'); } };

  // ---- Data ----
  const [deletePw, setDeletePw] = useState(''); const [deleteOpen, setDeleteOpen] = useState(false); const [deleting, setDeleting] = useState(false); const [exporting, setExporting] = useState(false);
  const doExport = async () => {
    setExporting(true);
    try {
      const data = mode === 'server' ? await api.account.exportData() : await exportLocalData();
      triggerBlobDownload(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `ded-export-${todayStr()}.json`);
      toast('Export downloaded as JSON.', 'success');
    } catch (e: any) { toast(e instanceof ApiError ? e.message : 'Export failed.', 'danger'); } finally { setExporting(false); }
  };
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [importPreview, setImportPreview] = useState<{ fileName: string; payload: BackupPayload; normalized: NormalizedBackup } | null>(null);
  const [importing, setImporting] = useState(false);
  const chooseImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) { toast('Backup files larger than 50 MB are not supported in the browser.', 'warning'); return; }
    try {
      const payload = parseBackupJson(await file.text());
      const normalized = normalizeBackupRecords(payload);
      if (normalized.total === 0) { toast('No restorable records were found in that backup.', 'warning'); return; }
      setImportPreview({ fileName: file.name, payload, normalized });
    } catch (e: any) { toast(e?.message ?? 'Could not read that backup file.', 'danger'); }
  };
  const doImport = async () => {
    if (!importPreview || !user) return;
    setImporting(true);
    try {
      const result = await restoreBackup(user.id, importPreview.payload);
      if (importPreview.payload.preferences && typeof importPreview.payload.preferences === 'object') await updatePreferences(importPreview.payload.preferences);
      if (importPreview.payload.profile && typeof importPreview.payload.profile === 'object') await saveProfile(importPreview.payload.profile);
      await useDataStore.getState().load(user.id);
      if (mode === 'server') await syncNow();
      toast(`Restored ${result.total} record${result.total === 1 ? '' : 's'} from backup.`, 'success');
      setImportPreview(null);
    } catch (e: any) { toast(e?.message ?? 'Restore failed. Your data was not changed where the error occurred.', 'danger'); } finally { setImporting(false); }
  };
  const doDelete = async () => {
    if (!deletePw) { toast('Enter your password to confirm.', 'warning'); return; }
    setDeleting(true);
    try { await deleteLocalAccount(deletePw); setDeleteOpen(false); toast(mode === 'server' ? 'Account and data deleted.' : 'Local account and data deleted.', 'info'); }
    catch (e: any) { toast(e?.message ?? 'Could not delete account.', 'danger'); } finally { setDeleting(false); }
  };
  const [resetOpen, setResetOpen] = useState(false);
  const doResetCursor = async () => { setResetOpen(false); await resetSyncCursor(user!.id); await syncNow(); toast('Sync cursor reset; records re-pulled from server.', 'info'); };

  const diary = prefs.diary; const notifications = prefs.notifications; const aiPrefs = prefs.ai;
  const patchDiary = (p: Partial<DiaryPrefs>) => void updatePrefs({ diary: { ...diary, ...p } });
  const patchNotifications = (p: Partial<NotificationPrefs>) => void updatePrefs({ notifications: { ...notifications, ...p } });
  const patchAi = (p: Partial<AIPrefs>) => void updatePrefs({ ai: { ...aiPrefs, ...p } });

  return (
    <div>
      <div className="page-header">
        <div>
          <div className="eyebrow">Preferences</div>
          <h1 className="page-title">Settings</h1>
          <div className="page-sub">Account, appearance, diary behaviour, notifications, reminders, AI providers, security, sync and your data.</div>
        </div>
      </div>

      <div className="row wrap" style={{ gap: 6, marginBottom: 18 }}>
        {TABS.map((t) => <button key={t.key} className={`chip ${tab === t.key ? 'active' : ''}`} onClick={() => setTab(t.key)}>{t.icon} {t.label}</button>)}
      </div>

      {tab === 'account' && (
        <div className="stack">
          <div className="card">
            <div className="card-title" style={{ fontSize: 19, marginBottom: 12 }}>Your identity</div>
            <div className="form-grid">
              <div className="field"><label htmlFor="set-name">Display name</label><div className="row" style={{ gap: 6 }}><input id="set-name" className="input grow" value={name} onChange={(e) => setName(e.target.value)} /><button className="btn btn-primary" onClick={() => void saveName()} disabled={!name.trim() || name.trim() === user?.name}>Save</button></div></div>
              <div className="field"><label htmlFor="set-email">Email</label><div className="row" style={{ gap: 6 }}><input id="set-email" className="input grow" value={user?.email ?? ''} readOnly disabled /><span className={`pill ${user?.emailVerified ? 'accent' : 'warn'}`}>{user?.emailVerified ? 'Verified' : 'Unverified'}</span></div></div>
              <div className="field"><label>Mode</label><div><span className={`pill ${mode === 'server' ? 'accent' : 'warn'}`}>{mode === 'server' ? 'Connected to server' : 'Local (on-device) mode'}</span><div className="hint" style={{ marginTop: 5 }}>{mode === 'server' ? 'Records sync between this device and your server account.' : 'Your data lives only in this browser. No server is storing or syncing it.'}</div></div></div>
              <div className="field"><label>Member since</label><div className="small" style={{ paddingTop: 8 }}>{user?.createdAt ? formatMediumDateLocal(user.createdAt) : '—'}</div></div>
            </div>
          </div>
          <div className="card">
            <div className="card-title" style={{ fontSize: 19, marginBottom: 4 }}>Profile</div>
            <div className="small muted" style={{ marginBottom: 12 }}>Context the assistant can use when AI record access is enabled. Leave anything you don’t want shared blank.</div>
            <div className="form-grid">
              <div className="field"><label htmlFor="pf-occ">Occupation / role</label><input id="pf-occ" className="input" value={profileForm.occupation} onChange={(e) => setProfileForm((f) => ({ ...f, occupation: e.target.value }))} /></div>
              <div className="field"><label htmlFor="pf-org">Organization</label><input id="pf-org" className="input" value={profileForm.organization} onChange={(e) => setProfileForm((f) => ({ ...f, organization: e.target.value }))} /></div>
              <div className="field"><label htmlFor="pf-loc">Location</label><input id="pf-loc" className="input" value={profileForm.location} onChange={(e) => setProfileForm((f) => ({ ...f, location: e.target.value }))} /></div>
              <div className="field"><label htmlFor="pf-tz">Timezone</label><input id="pf-tz" className="input" value={profileForm.timezone} onChange={(e) => setProfileForm((f) => ({ ...f, timezone: e.target.value }))} placeholder="IANA timezone, e.g. Europe/London" /></div>
              <div className="field span-2"><label htmlFor="pf-bio">About you</label><textarea id="pf-bio" className="input" rows={3} value={profileForm.bio} onChange={(e) => setProfileForm((f) => ({ ...f, bio: e.target.value }))} placeholder="Values, responsibilities, what you’re working on…" /></div>
              <div className="field span-2 row" style={{ gap: 8 }}><button className="btn btn-primary" onClick={() => void saveProfileForm()} disabled={savingProfile}>{savingProfile ? 'Saving…' : 'Save profile'}</button></div>
            </div>
          </div>
          <div className="card">
            <div className="card-title" style={{ fontSize: 19, marginBottom: 10 }}>Sessions</div>
            <div className="row wrap" style={{ gap: 8 }}>
              <button className="btn" onClick={() => void logout()}><Lock size={14} /> Sign out on this device</button>
              <button className="btn" onClick={() => setConfirmLogoutAll(true)}><ShieldCheck size={14} /> Sign out everywhere</button>
            </div>
            <div className="hint" style={{ marginTop: 8 }}>{mode === 'local' ? 'In local mode, signing out returns to the local account screen; your on-device data stays until you delete the account.' : 'Signing out everywhere revokes all sessions except this one — use Security to revoke this one too.'}</div>
          </div>
        </div>
      )}

      {tab === 'appearance' && (
        <div className="stack">
          <div className="card">
            <div className="card-title" style={{ fontSize: 19, marginBottom: 4 }}>Theme</div>
            <div className="small muted" style={{ marginBottom: 12 }}>Choose the look of your diary. Each theme has its own palette, typography and paper feel.</div>
            <div className="row wrap" style={{ gap: 10 }}>
              {THEMES.map((t) => (
                <button key={t.id} className={`theme-swatch ${prefs.theme === t.id ? 'active' : ''}`} onClick={() => void updatePrefs({ theme: t.id })}>
                  <div className="preview" style={{ background: t.bg, position: 'relative' }}><span style={{ position: 'absolute', left: 8, top: 10, width: 26, height: 4, borderRadius: 2, background: t.accent }} /><span style={{ position: 'absolute', left: 8, top: 20, width: 40, height: 3, borderRadius: 2, background: t.ink, opacity: .55 }} /><span style={{ position: 'absolute', right: 8, bottom: 7, width: 10, height: 10, borderRadius: 50, background: t.accent }} /></div>
                  <div className="small" style={{ fontWeight: 600 }}>{t.label}</div><div className="tiny faint">{t.desc}</div>
                </button>
              ))}
            </div>
          </div>
          <div className="card">
            <div className="card-title" style={{ fontSize: 19, marginBottom: 10 }}>Reading & navigation</div>
            <div className="field"><label htmlFor="font-scale">Diary font scale — {Math.round(diary.fontScale * 100)}%</label><input id="font-scale" type="range" min={0.9} max={1.3} step={0.05} value={diary.fontScale} onChange={(e) => patchDiary({ fontScale: Number(e.target.value) })} style={{ width: '100%', accentColor: 'var(--accent)' }} /><div className="hint">Affects diary and entry reading/writing text.</div></div>
            <ToggleRow label="Show word count" hint="Display live word counts while writing entries and diary pages." checked={diary.showWordCount} onChange={(v) => patchDiary({ showWordCount: v })} />
            <ToggleRow label="Hide navigation on scroll" hint="Tuck the sidebar/navigation away while scrolling long entries to maximise reading space." checked={diary.hideNavOnScroll} onChange={(v) => patchDiary({ hideNavOnScroll: v })} />
            <div className="field" style={{ marginTop: 12 }}><label htmlFor="auto-lock">Auto-lock after inactivity</label><select id="auto-lock" className="input" style={{ maxWidth: 260 }} value={prefs.autoLockMinutes} onChange={(e) => void updatePrefs({ autoLockMinutes: Number(e.target.value) })}><option value={0}>Never (not recommended)</option><option value={1}>After 1 minute</option><option value={5}>After 5 minutes</option><option value={10}>After 10 minutes</option><option value={15}>After 15 minutes</option><option value={30}>After 30 minutes</option><option value={60}>After 1 hour</option><option value={240}>After 4 hours</option></select><div className="hint" style={{ marginTop: 4 }}>Requires a PIN to have effect. When locked, the app asks for your PIN (or account password on a device without a local PIN verifier).</div></div>
          </div>
        </div>
      )}

      {tab === 'diary' && (
        <div className="stack">
          <div className="card">
            <div className="card-title" style={{ fontSize: 19, marginBottom: 12 }}>Diary behaviour</div>
            <div className="form-grid">
              <div className="field"><label htmlFor="d-mode">Default editor mode for new entries</label><select id="d-mode" className="input" value={diary.defaultMode} onChange={(e) => patchDiary({ defaultMode: e.target.value as DiaryPrefs['defaultMode'] })}><option value="rich">Rich text (flowing document)</option><option value="blocks">Blocks (structured sections, voice notes, media)</option></select></div>
              <div className="field"><label htmlFor="d-cal">Default calendar view</label><select id="d-cal" className="input" value={diary.calendarDefaultView} onChange={(e) => patchDiary({ calendarDefaultView: e.target.value as DiaryPrefs['calendarDefaultView'] })}><option value="day">Day</option><option value="week">Week</option><option value="month">Month</option><option value="year">Year</option></select></div>
              <div className="field"><label htmlFor="d-week">Week starts on</label><select id="d-week" className="input" value={diary.startOfWeek} onChange={(e) => patchDiary({ startOfWeek: Number(e.target.value) as 0 | 1 })}><option value={1}>Monday</option><option value={0}>Sunday</option></select></div>
              <div className="field"><label htmlFor="d-tpl">Default diary template</label><select id="d-tpl" className="input" value={diary.defaultTemplateId ?? ''} onChange={(e) => patchDiary({ defaultTemplateId: e.target.value || null })}><option value="">Blank page (no template)</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
            </div>
            <div className="hint" style={{ marginTop: 8 }}>Templates fill new diary pages with guided prompts — you can always change them per page. Manage and create templates from the Diary page.</div>
          </div>
        </div>
      )}

      {tab === 'notifications' && (
        <div className="stack">
          <div className="card">
            <div className="card-title" style={{ fontSize: 19, marginBottom: 8 }}>Delivery</div>
            <ToggleRow label="In-app notifications" hint="Show reminders, due tasks, commitments and goal check-ins in the notification bell." checked={notifications.inApp} onChange={(v) => patchNotifications({ inApp: v })} />
            <ToggleRow label="Browser notifications" hint="Ask this browser to show desktop notifications when the app is open in a tab." checked={notifications.browser} onChange={async (v) => {
              if (v) { const perm = await requestBrowserNotifications(); if (perm !== 'granted') { toast(perm === 'denied' ? 'Browser notifications are blocked in your browser settings.' : 'Browser notification permission was not granted.', 'warning'); return; } }
              patchNotifications({ browser: v });
            }} />
            <div style={{ marginTop: 12 }}>
              <ToggleRow label="Quiet hours" hint="Suppress notification alerts during this window (they still appear afterwards)." checked={notifications.quietHours.enabled} onChange={(v) => patchNotifications({ quietHours: { ...notifications.quietHours, enabled: v } })} />
              {notifications.quietHours.enabled && <div className="row wrap" style={{ gap: 8, marginTop: 10 }}><label className="small muted">From <input type="time" className="input input-sm" style={{ width: 120, marginLeft: 4 }} value={notifications.quietHours.start} onChange={(e) => patchNotifications({ quietHours: { ...notifications.quietHours, start: e.target.value } })} /></label><label className="small muted">To <input type="time" className="input input-sm" style={{ width: 120, marginLeft: 4 }} value={notifications.quietHours.end} onChange={(e) => patchNotifications({ quietHours: { ...notifications.quietHours, end: e.target.value } })} /></label></div>}
            </div>
          </div>
          <div className="card">
            <div className="card-title" style={{ fontSize: 19, marginBottom: 6 }}>Categories</div>
            <div className="small muted" style={{ marginBottom: 6 }}>Choose which kinds of gentle nudges you want to receive.</div>
            {Object.keys(CATEGORY_LABELS).map((key) => (
              <ToggleRow key={key} label={CATEGORY_LABELS[key]} checked={notifications.categories[key] !== false} onChange={(v) => patchNotifications({ categories: { ...notifications.categories, [key]: v } })} />
            ))}
          </div>
        </div>
      )}

      {tab === 'reminders' && (
        <div className="stack">
          <div className="row between wrap" style={{ gap: 8 }}>
            <div><div className="card-title" style={{ fontSize: 19 }}>Reminders</div><div className="small muted" style={{ marginTop: 3 }}>Daily planning, evening reflection, weekly/monthly reviews and your own custom nudges. Reminders are synced with your account.</div></div>
            <button className="btn btn-primary" onClick={() => setRemEditing(null)}><Plus size={15} /> New reminder</button>
          </div>
          {reminders.length === 0 ? <EmptyState icon={<AlarmClock size={28} />} title="No reminders yet" action={<button className="btn btn-primary" onClick={() => setRemEditing(null)}><Plus size={14} /> Create a reminder</button>}>Default planning and reflection reminders appear after your first visit to My Day. You can add your own at any time.</EmptyState> : (
            <div className="stack">
              {reminders.map((r) => (
                <div className="card" key={r.id} style={{ padding: 14, opacity: r.enabled ? 1 : .6 }}>
                  <div className="row between top wrap" style={{ gap: 10 }}>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="row wrap" style={{ gap: 5, marginBottom: 4 }}><span className="pill accent">{CATEGORY_LABELS[r.category] ?? r.category}</span>{r.recurrence && <span className="pill">{humanRecurrence(r.recurrence)}</span>}<span className={`pill ${r.enabled ? '' : 'warn'}`}>{r.enabled ? 'Enabled' : 'Paused'}</span></div>
                      <div style={{ fontWeight: 600 }}>{r.title}</div>
                      {r.note && <div className="small muted" style={{ marginTop: 2 }}>{r.note}</div>}
                      <div className="tiny faint" style={{ marginTop: 5 }}>{formatDateTime(r.remindAt)}{r.lastFiredAt ? ` · last fired ${formatRelativeTime(r.lastFiredAt)}` : ''}</div>
                    </div>
                    <div className="row" style={{ gap: 4 }}>
                      <label className="row small muted" style={{ gap: 5, marginRight: 6, cursor: 'pointer' }}><input type="checkbox" checked={r.enabled} onChange={(e) => void toggleReminder(r, e.target.checked)} /> On</label>
                      <button className="icon-btn" style={{ width: 30, height: 30 }} title="Edit reminder" onClick={() => setRemEditing(r)}><Pencil size={14} /></button>
                      <button className="icon-btn" style={{ width: 30, height: 30, color: 'var(--danger)' }} title="Delete reminder" onClick={() => setRemDelete(r)}><Trash2 size={14} /></button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'ai' && (
        <div className="stack">
          <div className="card">
            <div className="row between wrap" style={{ gap: 8, marginBottom: 6 }}>
              <div><div className="card-title" style={{ fontSize: 19 }}>AI Assistant</div><div className="small muted" style={{ marginTop: 3 }}>{mode === 'local' ? 'AI requires the connected server. In local mode no provider can be called and your data never leaves this device.' : ai.available ? 'AI is enabled and a primary provider is configured.' : ai.reason ?? 'AI is not ready yet.'}</div></div>
              <span className={`pill ${ai.available ? 'accent' : 'warn'}`}><Sparkles size={11} /> {ai.available ? 'Active' : 'Inactive'}</span>
            </div>
            <ToggleRow label="Enable AI features" hint="Master switch for the assistant, diary help, briefings, research and AI reports. When off, no AI calls are made." checked={aiPrefs.enabled} onChange={(v) => patchAi({ enabled: v })} />
            <ToggleRow label="Allow AI to access records" hint="When enabled, records you marked AI-accessible (and not restricted) can be sent to your provider as context. Restricted records are always excluded." checked={aiPrefs.recordAccess} disabled={mode !== 'server'} onChange={(v) => patchAi({ recordAccess: v })} />
            <div className="field" style={{ marginTop: 12 }}><label htmlFor="ai-limit">Monthly token budget</label><input id="ai-limit" type="number" min={1000} step={1000} className="input" style={{ maxWidth: 220 }} value={aiPrefs.monthlyTokenLimit} onChange={(e) => patchAi({ monthlyTokenLimit: Math.max(1000, Number(e.target.value) || 200000) })} /><div className="hint" style={{ marginTop: 4 }}>Requests stop being sent when this month’s usage reaches the budget. {ai.status ? `${ai.status.monthUsageTokens.toLocaleString()} tokens used this month.` : ''}</div></div>
          </div>

          <div className="card">
            <div className="card-title" style={{ fontSize: 19, marginBottom: 6 }}>Capabilities</div>
            <div className="small muted" style={{ marginBottom: 4 }}>Enable or disable individual assistant behaviours. Disabled capabilities are never invoked and are hidden from the relevant screens.</div>
            {AI_CAPABILITIES.map((c) => <ToggleRow key={c.id} label={c.label} hint={c.description} checked={aiPrefs.capabilities[c.id as keyof typeof aiPrefs.capabilities] !== false} onChange={(v) => patchAi({ capabilities: { ...aiPrefs.capabilities, [c.id]: v } })} />)}
          </div>

          <div className="card">
            <div className="row between wrap" style={{ gap: 8, marginBottom: 8 }}>
              <div><div className="card-title" style={{ fontSize: 19 }}><Plug size={17} style={{ verticalAlign: -2 }} /> Providers</div><div className="small muted" style={{ marginTop: 3 }}>Bring your own AI: OpenAI, Anthropic, Google Gemini or DeepSeek, a custom OpenAI-compatible endpoint (Ollama, vLLM, LM Studio) or a local OpenCode server. Keys are encrypted on the server.</div></div>
              <button className="btn btn-primary" onClick={() => setProvEdit(null)} disabled={mode !== 'server'}><Plus size={14} /> Add provider</button>
            </div>
            {mode !== 'server' ? <div className="small muted">Connect to your server to configure providers.</div> : provLoading && providers.length === 0 ? <div className="row muted small" style={{ gap: 6 }}><Loader2 size={14} className="spin" /> Loading providers…</div> : providers.length === 0 ? <div className="card" style={{ background: 'var(--bg-soft)', padding: 12 }}><div className="small">No providers configured yet. Add one above, then test the connection and choose it as primary below.</div></div> : (
              <div className="stack-sm">{providers.map((p) => (
                <div className="card" key={p.id} style={{ padding: 12 }}>
                  <div className="row between top wrap" style={{ gap: 8 }}>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="row wrap" style={{ gap: 5, marginBottom: 3 }}>
                        {aiPrefs.primaryProviderId === p.id && <span className="pill accent">Primary</span>}
                        {aiPrefs.fallbackProviderId === p.id && <span className="pill">Fallback</span>}
                        <span className={`pill ${p.enabled ? '' : 'warn'}`}>{p.enabled ? 'Enabled' : 'Disabled'}</span>
                        <span className="pill">{titleCase(p.provider)}</span>
                        <span className={`pill ${p.hasKey ? '' : 'warn'}`}>{p.hasKey ? 'Key saved' : catalogRequiresKey(p.provider) ? 'Key missing' : 'No key'}</span>
                      </div>
                      <div style={{ fontWeight: 600 }}>{p.label} <span className="muted" style={{ fontWeight: 400 }}>· {p.model}</span></div>
                      {p.baseUrl && <div className="tiny faint" style={{ marginTop: 2 }}>{p.baseUrl}</div>}
                      {testResults[p.id] && <div className="small" style={{ marginTop: 5, color: testResults[p.id].ok ? 'var(--success, var(--accent))' : 'var(--danger)' }}>{testResults[p.id].message}</div>}
                    </div>
                    <div className="row wrap" style={{ gap: 4 }}>
                      <button className="btn btn-sm" onClick={() => void testProvider(p)} disabled={testingId === p.id}>{testingId === p.id ? <Loader2 size={13} className="spin" /> : <Plug size={13} />} Test</button>
                      <button className="icon-btn" style={{ width: 30, height: 30 }} title="Edit provider" onClick={() => setProvEdit(p)}><Pencil size={14} /></button>
                      <button className="icon-btn" style={{ width: 30, height: 30, color: 'var(--danger)' }} title="Delete provider" onClick={() => setProvDelete(p)}><Trash2 size={14} /></button>
                    </div>
                  </div>
                </div>
              ))}</div>
            )}
            {providers.length > 0 && (
              <div className="form-grid" style={{ marginTop: 12 }}>
                <div className="field"><label htmlFor="ai-primary">Primary provider</label><select id="ai-primary" className="input" value={aiPrefs.primaryProviderId ?? ''} onChange={(e) => patchAi({ primaryProviderId: e.target.value || null })}><option value="">None</option>{providers.map((p) => <option key={p.id} value={p.id}>{p.label} ({p.model})</option>)}</select></div>
                <div className="field"><label htmlFor="ai-fallback">Fallback provider (optional)</label><select id="ai-fallback" className="input" value={aiPrefs.fallbackProviderId ?? ''} onChange={(e) => patchAi({ fallbackProviderId: e.target.value || null })}><option value="">None</option>{providers.filter((p) => p.id !== aiPrefs.primaryProviderId).map((p) => <option key={p.id} value={p.id}>{p.label} ({p.model})</option>)}</select></div>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'security' && (
        <div className="stack">
          <div className="card">
            <div className="card-title" style={{ fontSize: 19, marginBottom: 10 }}><KeyRound size={17} style={{ verticalAlign: -2 }} /> Password</div>
            <div className="form-grid">
              <div className="field span-2"><label htmlFor="pw-cur">Current password</label><input id="pw-cur" type="password" className="input" value={pwCur} onChange={(e) => setPwCur(e.target.value)} autoComplete="current-password" /></div>
              <div className="field"><label htmlFor="pw-new">New password (min 10 characters)</label><input id="pw-new" type="password" className="input" value={pwNew} onChange={(e) => setPwNew(e.target.value)} autoComplete="new-password" /></div>
              <div className="field"><label htmlFor="pw-conf">Confirm new password</label><input id="pw-conf" type="password" className="input" value={pwConfirm} onChange={(e) => setPwConfirm(e.target.value)} autoComplete="new-password" /></div>
              <div className="field span-2"><button className="btn btn-primary" onClick={() => void changePassword()} disabled={pwBusy || !pwCur || !pwNew}>{pwBusy ? 'Changing…' : 'Change password'}</button></div>
            </div>
          </div>

          <div className="card">
            <div className="card-title" style={{ fontSize: 19, marginBottom: 4 }}><Lock size={17} style={{ verticalAlign: -2 }} /> PIN lock</div>
            <div className="small muted" style={{ marginBottom: 10 }}>A PIN locks the app locally after inactivity or when you choose Lock. {mode === 'server' ? 'It is verified by the server when online and by a locally stored PBKDF2 verifier offline.' : 'In local mode the PIN is verified locally with PBKDF2 and never leaves this device.'}</div>
            {!user?.hasPin ? (
              <div className="form-grid">
                <div className="field"><label htmlFor="pin-new">New PIN (4–8 digits)</label><input id="pin-new" type="password" inputMode="numeric" className="input" value={pinNew} onChange={(e) => setPinNew(e.target.value.replace(/\D/g, '').slice(0, 8))} autoComplete="off" /></div>
                <div className="field"><label htmlFor="pin-conf">Confirm PIN</label><input id="pin-conf" type="password" inputMode="numeric" className="input" value={pinConfirm} onChange={(e) => setPinConfirm(e.target.value.replace(/\D/g, '').slice(0, 8))} autoComplete="off" /></div>
                <div className="field span-2"><button className="btn btn-primary" onClick={() => void doSetPin()} disabled={pinBusy || !pinNew || !pinConfirm}>{pinBusy ? 'Saving…' : 'Set PIN'}</button></div>
              </div>
            ) : (
              <div className="stack">
                <div className="form-grid">
                  <div className="field"><label htmlFor="pin-cur">Current PIN</label><input id="pin-cur" type="password" inputMode="numeric" className="input" value={pinCur} onChange={(e) => setPinCur(e.target.value.replace(/\D/g, '').slice(0, 8))} autoComplete="off" /></div>
                  <div className="field"><label htmlFor="pin-n2">New PIN</label><input id="pin-n2" type="password" inputMode="numeric" className="input" value={pinNew} onChange={(e) => setPinNew(e.target.value.replace(/\D/g, '').slice(0, 8))} autoComplete="off" /></div>
                  <div className="field"><label htmlFor="pin-c2">Confirm new PIN</label><input id="pin-c2" type="password" inputMode="numeric" className="input" value={pinConfirm} onChange={(e) => setPinConfirm(e.target.value.replace(/\D/g, '').slice(0, 8))} autoComplete="off" /></div>
                  <div className="field" style={{ display: 'flex', alignItems: 'flex-end' }}><button className="btn btn-primary" onClick={() => void doChangePin()} disabled={pinBusy || !pinCur || !pinNew}>{pinBusy ? 'Saving…' : 'Change PIN'}</button></div>
                </div>
                <div className="card" style={{ background: 'var(--bg-soft)', padding: 12 }}>
                  <div className="small" style={{ fontWeight: 600, marginBottom: 6 }}>Remove PIN</div>
                  <div className="row wrap" style={{ gap: 8 }}><input type="password" className="input" style={{ maxWidth: 260 }} placeholder="Account password" value={pinRemovePw} onChange={(e) => setPinRemovePw(e.target.value)} autoComplete="current-password" /><button className="btn btn-danger" onClick={() => void doRemovePin()} disabled={pinBusy || !pinRemovePw}>Remove PIN</button></div>
                </div>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-title" style={{ fontSize: 19, marginBottom: 4 }}><ShieldCheck size={17} style={{ verticalAlign: -2 }} /> Two-factor authentication (TOTP)</div>
            {mode !== 'server' ? <div className="small muted">Two-factor authentication requires a server account. In local mode your account only exists on this device.</div> : user?.mfaEnabled ? (
              <div className="stack-sm">
                <span className="pill accent">MFA is enabled on your account</span>
                <div className="form-grid">
                  <div className="field"><label htmlFor="mfa-off-pw">Password</label><input id="mfa-off-pw" type="password" className="input" value={mfaOffPw} onChange={(e) => setMfaOffPw(e.target.value)} autoComplete="current-password" /></div>
                  <div className="field"><label htmlFor="mfa-off-code">Authenticator code</label><input id="mfa-off-code" className="input" value={mfaOffCode} onChange={(e) => setMfaOffCode(e.target.value)} inputMode="numeric" placeholder="123456" /></div>
                  <div className="field span-2"><button className="btn btn-danger" onClick={() => void disableMfa()} disabled={mfaBusy || !mfaOffPw || !mfaOffCode}>{mfaBusy ? 'Working…' : 'Disable two-factor authentication'}</button></div>
                </div>
              </div>
            ) : !mfaSetup ? (
              <div><div className="small muted" style={{ marginBottom: 8 }}>Add a second step at sign-in using any authenticator app (Google Authenticator, Aegis, 1Password, etc.).</div><button className="btn btn-primary" onClick={() => void startMfa()} disabled={mfaBusy}>{mfaBusy ? 'Preparing…' : 'Set up two-factor authentication'}</button></div>
            ) : (
              <div className="stack-sm">
                <div className="small muted">1. Add this secret to your authenticator app (or use the setup URI if your app supports it):</div>
                <div className="card" style={{ padding: 10, background: 'var(--bg-soft)' }}><div className="small" style={{ fontFamily: 'ui-monospace, monospace', wordBreak: 'break-all', fontWeight: 600 }}>{mfaSetup.secret}</div><div className="tiny faint" style={{ marginTop: 5, wordBreak: 'break-all' }}>{mfaSetup.otpauthUri}</div></div>
                <div className="small muted">2. Enter the 6-digit code shown in your app:</div>
                <div className="row" style={{ gap: 8 }}><input className="input" style={{ maxWidth: 160 }} inputMode="numeric" placeholder="000000" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} autoFocus /><button className="btn btn-primary" onClick={() => void enableMfa()} disabled={mfaBusy || !mfaCode.trim()}>{mfaBusy ? 'Verifying…' : 'Enable MFA'}</button><button className="btn" onClick={() => { setMfaSetup(null); setMfaCode(''); }}>Cancel</button></div>
              </div>
            )}
            {recoveryCodes && (
              <div className="card" style={{ marginTop: 12, borderColor: 'var(--accent)' }}>
                <div className="small" style={{ fontWeight: 600, marginBottom: 6 }}>Recovery codes — save these somewhere safe</div>
                <div className="small muted" style={{ marginBottom: 8 }}>Each code can be used once to sign in if you lose your authenticator. They will not be shown again.</div>
                <div className="grid grid-2" style={{ gap: 4, fontFamily: 'ui-monospace, monospace', fontSize: 13 }}>{recoveryCodes.map((c) => <code key={c}>{c}</code>)}</div>
                <button className="btn btn-sm" style={{ marginTop: 10 }} onClick={() => { void navigator.clipboard?.writeText(recoveryCodes.join('\n')).then(() => toast('Recovery codes copied.', 'success')).catch(() => toast('Could not copy.', 'warning')); }}>Copy codes</button>
              </div>
            )}
          </div>

          {mode === 'server' && (
            <>
              <div className="card">
                <div className="row between wrap" style={{ gap: 8, marginBottom: 8 }}><div className="card-title" style={{ fontSize: 19 }}><Smartphone size={17} style={{ verticalAlign: -2 }} /> Active sessions</div><button className="btn btn-sm" onClick={() => void revokeOthers()}>Revoke all other sessions</button></div>
                {secLoading && sessions.length === 0 ? <div className="small muted row" style={{ gap: 6 }}><Loader2 size={14} className="spin" /> Loading…</div> : sessions.length === 0 ? <div className="small muted">No sessions found.</div> : (
                  <div className="stack-sm">{sessions.map((s) => (
                    <div className="row between top wrap card" key={s.id} style={{ padding: 11, gap: 8 }}>
                      <div className="grow" style={{ minWidth: 0 }}>
                        <div className="row wrap" style={{ gap: 5, marginBottom: 3 }}>{s.current && <span className="pill accent">This device</span>}{s.revokedAt && <span className="pill danger">Revoked</span>}<span className="pill">{titleCase(s.deviceType || 'device')}</span></div>
                        <div className="small" style={{ fontWeight: 600 }}>{s.deviceName || 'Unknown device'}</div>
                        <div className="tiny faint" style={{ marginTop: 2 }}>{s.ip || 'unknown ip'} · last seen {formatRelativeTime(s.lastSeenAt)} · expires {formatDateTime(s.expiresAt)}</div>
                      </div>
                      {!s.current && !s.revokedAt && <button className="btn btn-sm btn-danger" onClick={() => void revokeSession(s.id)}>Revoke</button>}
                    </div>
                  ))}</div>
                )}
              </div>
              <div className="card">
                <div className="card-title" style={{ fontSize: 19, marginBottom: 8 }}>Recent security activity</div>
                {events.length === 0 ? <div className="small muted">No security events recorded yet.</div> : (
                  <div className="stack-sm" style={{ maxHeight: 280, overflow: 'auto' }}>{events.map((ev) => (
                    <div className="row between small" key={ev.id} style={{ gap: 8, borderBottom: '1px solid var(--border)', paddingBottom: 6 }}><div><span style={{ fontWeight: 600 }}>{ev.type.replace(/_/g, ' ')}</span>{ev.detail ? <span className="muted"> — {ev.detail}</span> : null}</div><span className="tiny faint" style={{ whiteSpace: 'nowrap' }}>{formatDateTime(ev.createdAt)}</span></div>
                  ))}</div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'sync' && (
        <div className="stack">
          <div className="card">
            <div className="row between wrap" style={{ gap: 8 }}>
              <div>
                <div className="card-title" style={{ fontSize: 19 }}>Sync status</div>
                <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
                  <span className={`pill ${sync.state === 'idle' ? 'accent' : sync.state === 'syncing' ? 'warn' : sync.state === 'error' || sync.state === 'offline' ? 'danger' : ''}`}>{titleCase(sync.state)}</span>
                  <span className="pill">{sync.pending} pending change{sync.pending === 1 ? '' : 's'}</span>
                  {sync.lastSyncedAt && <span className="pill">Last synced {formatRelativeTime(sync.lastSyncedAt)}</span>}
                  {sync.conflicts.length > 0 && <span className="pill danger">{sync.conflicts.length} conflict{sync.conflicts.length === 1 ? '' : 's'}</span>}
                </div>
                {sync.error && <div className="small" style={{ color: 'var(--danger)', marginTop: 6 }}>{sync.error}</div>}
                <div className="hint" style={{ marginTop: 8 }}>{mode === 'local' ? 'You are in local mode: everything is stored only on this device and there is nothing to sync. Connect to a server account to sync across devices.' : 'Changes are saved locally first, then pushed to your account. When two devices edit the same record, the conflict appears below for you to resolve — nothing is overwritten silently.'}</div>
              </div>
              <div className="row" style={{ gap: 6 }}><button className="btn btn-primary" onClick={() => void syncNow()} disabled={sync.state === 'syncing' || mode !== 'server'}><RefreshCw size={14} className={sync.state === 'syncing' ? 'spin' : ''} /> Sync now</button><button className="btn" onClick={() => setResetOpen(true)} disabled={mode !== 'server'}>Reset cursor</button></div>
            </div>
          </div>
          <div className="card">
            <div className="card-title" style={{ fontSize: 19, marginBottom: 4 }}>Conflicts</div>
            <div className="small muted" style={{ marginBottom: 10 }}>These records were changed on two devices. Pick the version to keep. “Keep both” saves the other version as a separate copy where supported.</div>
            {sync.conflicts.length === 0 ? <div className="small muted">No conflicts — all changes merged cleanly.</div> : (
              <div className="stack">
                {sync.conflicts.map((c) => (
                  <div className="card" key={c.id} style={{ padding: 12, borderColor: 'var(--danger)' }}>
                    <div className="row wrap" style={{ gap: 6, marginBottom: 6 }}><span className="pill danger">Conflict</span><span className="pill">{titleCase(c.entity.replace(/_/g, ' '))}</span><span className="pill">{c.recordId}</span><span className="tiny faint">detected {formatRelativeTime(c.detectedAt)}</span></div>
                    <div className="grid grid-2" style={{ gap: 8 }}>
                      <div><div className="tiny muted" style={{ textTransform: 'uppercase', letterSpacing: '.08em', marginBottom: 3 }}>This device</div><pre className="small" style={{ margin: 0, padding: 8, background: 'var(--bg-soft)', borderRadius: 6, maxHeight: 130, overflow: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{c.local ? JSON.stringify(c.local, null, 2).slice(0, 1200) : 'Deleted on this device'}</pre></div>
                      <div><div className="tiny muted" style={{ textTransform: 'uppercase', letterSpacing: '.08em', marginBottom: 3 }}>Server</div><pre className="small" style={{ margin: 0, padding: 8, background: 'var(--bg-soft)', borderRadius: 6, maxHeight: 130, overflow: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{JSON.stringify(c.server.data, null, 2).slice(0, 1200)}</pre></div>
                    </div>
                    <div className="row wrap" style={{ gap: 6, marginTop: 10 }}>
                      <button className="btn btn-sm btn-primary" onClick={async () => { try { await resolveConflict(c.id, 'local'); toast('Kept this device’s version.', 'success'); } catch (e: any) { toast(e?.message ?? 'Resolution failed.', 'danger'); } }}>Keep this device’s version</button>
                      <button className="btn btn-sm" onClick={async () => { try { await resolveConflict(c.id, 'server'); toast('Kept the server version.', 'success'); } catch (e: any) { toast(e?.message ?? 'Resolution failed.', 'danger'); } }}>Keep server version</button>
                      <button className="btn btn-sm" onClick={async () => { try { await resolveConflict(c.id, 'both'); toast('Saved both versions.', 'success'); } catch (e: any) { toast(e?.message ?? 'Resolution failed.', 'danger'); } }}>Keep both</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'app' && <PwaPanel />}

      {tab === 'data' && (
        <div className="stack">
          <div className="card">
            <div className="card-title" style={{ fontSize: 19, marginBottom: 6 }}><Download size={17} style={{ verticalAlign: -2 }} /> Export your data</div>
            <div className="small muted" style={{ marginBottom: 10 }}>Download everything in your account as a structured JSON file: diary pages, entries, versions, tasks, commitments, goals, reminders, knowledge items, documents metadata, conversations, reports, templates, notifications, preferences and profile. Attachments/files are referenced and remain on the {mode === 'server' ? 'server' : 'device'}.</div>
            <button className="btn btn-primary" onClick={() => void doExport()} disabled={exporting}>{exporting ? <><Loader2 size={14} className="spin" /> Preparing export…</> : <><Download size={14} /> Export all data (JSON)</>}</button>
          </div>
          <div className="card">
            <div className="card-title" style={{ fontSize: 19, marginBottom: 6 }}><Upload size={17} style={{ verticalAlign: -2 }} /> Restore from backup</div>
            <div className="small muted" style={{ marginBottom: 10 }}>Import a JSON export created by Executive Diary. Restoring merges records by ID: records with the same ID are updated, other records in your account are kept, and duplicate IDs inside the backup are only imported once. Attachments/files remain on the server or device and are not embedded in the JSON.</div>
            <input ref={importInputRef} type="file" accept="application/json,.json" style={{ display: 'none' }} onChange={(e) => void chooseImportFile(e)} aria-label="Choose backup file" />
            <button className="btn" onClick={() => importInputRef.current?.click()}><Upload size={14} /> Choose backup file…</button>
          </div>
          <div className="card">
            <div className="card-title" style={{ fontSize: 19, marginBottom: 6 }}><CircleHelp size={17} style={{ verticalAlign: -2 }} /> How your privacy works</div>
            <div className="small muted" style={{ lineHeight: 1.65 }}>
              <p><b>Privacy by default.</b> Every record has privacy flags. Only records you mark <b>AI-accessible</b> (and not <b>restricted</b>) can be sent to your configured AI provider. <b>Restricted</b> records are never sent to AI, never proposed for the Knowledgebase and cannot be shared without an explicit warning.</p>
              <p><b>Knowledgebase is opt-in.</b> Diary entries are never added automatically. Proposing an entry sends it to the Review queue; only approved items are searched by the assistant. Only approved, AI-accessible documents are included.</p>
              <p><b>Sharing is per-record.</b> A record must be marked <b>shareable</b> before you can grant view, comment or edit access to someone by email. You can revoke access at any time in Shared.</p>
              <p><b>Local mode is truly local.</b> When the server isn’t reachable, the app runs on-device storage (IndexedDB), makes no AI calls, and clearly labels the mode. Nothing is silently uploaded later except through sync when you are signed in to a server account.</p>
            </div>
          </div>
          <div className="card" style={{ borderColor: 'var(--danger)' }}>
            <div className="card-title" style={{ fontSize: 19, marginBottom: 4, color: 'var(--danger)' }}><AlertTriangle size={17} style={{ verticalAlign: -2 }} /> Danger zone</div>
            <div className="small muted" style={{ marginBottom: 10 }}>Deleting your account permanently removes {mode === 'server' ? 'your account, all synced records, files, knowledge documents, shares, sessions and AI provider configurations from the server, plus local caches on this device.' : 'your local account and every record stored in this browser. This cannot be undone.'}</div>
            <button className="btn btn-danger" onClick={() => setDeleteOpen(true)}><Trash2 size={14} /> Delete my account and data</button>
          </div>
        </div>
      )}

      {remEditing !== undefined && <ReminderModal reminder={remEditing} onClose={() => setRemEditing(undefined)} />}
      {remDelete && <ConfirmDialog title="Delete reminder?" message={`“${remDelete.title}” will be removed from all synced devices.`} confirmLabel="Delete reminder" danger onCancel={() => setRemDelete(null)} onConfirm={() => void deleteReminder()} />}
      {provEdit !== undefined && <ProviderModal provider={provEdit} onClose={() => setProvEdit(undefined)} onSaved={() => { void loadProviders(); void ai.refresh(); }} />}
      {provDelete && <ConfirmDialog title="Remove AI provider?" message={`${provDelete.label} (${provDelete.model}) and its saved API key will be permanently deleted. Any conversations using it will fall back or stop working.`} confirmLabel="Remove provider" danger onCancel={() => setProvDelete(null)} onConfirm={() => void deleteProvider()} />}
      {confirmLogoutAll && <ConfirmDialog title="Sign out everywhere?" message="All other sessions will be revoked immediately. You will stay signed in on this device." confirmLabel="Sign out other sessions" onCancel={() => setConfirmLogoutAll(false)} onConfirm={async () => { setConfirmLogoutAll(false); try { if (mode === 'server') await api.auth.revokeOtherSessions(); toast('Other sessions signed out.', 'success'); } catch (e: any) { toast(e instanceof ApiError ? e.message : 'Could not revoke sessions.', 'danger'); } }} />}
      {resetOpen && <ConfirmDialog title="Reset sync cursor?" message="All records will be re-downloaded from the server on the next sync. Local changes are not deleted, but unresolved local edits may appear as conflicts if the server copy differs." confirmLabel="Reset and re-sync" onCancel={() => setResetOpen(false)} onConfirm={() => void doResetCursor()} />}
      {importPreview && (
        <Modal title="Restore from backup" onClose={() => { if (!importing) setImportPreview(null); }} footer={<><button className="btn" onClick={() => setImportPreview(null)} disabled={importing}>Cancel</button><button className="btn btn-primary" onClick={() => void doImport()} disabled={importing}>{importing ? <><Loader2 size={14} className="spin" /> Restoring…</> : `Restore ${importPreview.normalized.total} record${importPreview.normalized.total === 1 ? '' : 's'}`}</button></>}>
          <div className="stack-sm">
            <div className="small"><b>{importPreview.fileName}</b> contains {importPreview.normalized.total} record{importPreview.normalized.total === 1 ? '' : 's'}:</div>
            <div className="row wrap" style={{ gap: 6 }}>
              {Object.entries(importPreview.normalized.counts).filter(([, count]) => count > 0).map(([entity, count]) => <span className="pill" key={entity}>{titleCase(entity.replace(/_/g, ' '))}: {count}</span>)}
            </div>
            <div className="small muted">Records with matching IDs will be replaced by the backup copy. Records not in this backup stay untouched. Your preferences and profile from the backup will also be applied. On a server account the restored records are queued for sync immediately.</div>
            <div className="small" style={{ color: 'var(--warn)' }}>If the same records were changed on the server, conflicts will appear in Settings → Sync for you to resolve rather than being overwritten silently.</div>
          </div>
        </Modal>
      )}
      {deleteOpen && (
        <Modal title="Delete account and all data" onClose={() => { if (!deleting) { setDeleteOpen(false); setDeletePw(''); } }} footer={<><button className="btn" onClick={() => { setDeleteOpen(false); setDeletePw(''); }} disabled={deleting}>Cancel</button><button className="btn btn-danger" onClick={() => void doDelete()} disabled={deleting || !deletePw}>{deleting ? 'Deleting…' : 'Permanently delete account'}</button></>}>
          <div className="stack-sm">
            <div className="small" style={{ color: 'var(--danger)', fontWeight: 600 }}>This action is permanent and cannot be undone.</div>
            <div className="small muted">{mode === 'server' ? 'Your account, all records, files, documents, shares and sessions will be erased from the server. Data cached in this browser is cleared too.' : 'Your local account and every record stored in this browser will be erased.'}</div>
            <div className="field"><label htmlFor="del-pw">Enter your password to confirm</label><input id="del-pw" type="password" className="input" value={deletePw} onChange={(e) => setDeletePw(e.target.value)} autoComplete="current-password" autoFocus /></div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function formatMediumDateLocal(iso: string): string { try { return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }); } catch { return iso; } }
function catalogRequiresKey(type: AIProviderType): boolean { return AI_PROVIDER_CATALOG.find((c) => c.id === type)?.requiresKey ?? false; }
void getAllOwnedRaw;
