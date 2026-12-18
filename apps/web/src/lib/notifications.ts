import type { Recurrence, Reminder, ReminderCategory } from '@ded/shared';
import { db, nowIso, type AppNotification } from './db';
import { emitDataChange } from './events';
import { saveRecord } from './records';
import { addMinutes, addDays, nextOccurrenceDateTime, parseDateStr, toDateStr, todayStr } from './dates';
import { useAuthStore } from '../state/auth';

const SEEDED_FLAG = 'remindersSeeded';

function atLocal(dateStr: string, hour: number, minute = 0): string {
  const d = parseDateStr(dateStr);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}
function nextDaily(hour: number, minute: number, from = new Date()): string {
  const d = new Date(from);
  const candidate = new Date(d); candidate.setHours(hour, minute, 0, 0);
  if (candidate.getTime() <= d.getTime()) candidate.setDate(candidate.getDate() + 1);
  return candidate.toISOString();
}
function nextWeekly(weekday: number, hour: number, minute: number, from = new Date()): string {
  const candidate = new Date(from);
  const diff = (weekday - candidate.getDay() + 7) % 7;
  candidate.setDate(candidate.getDate() + diff);
  candidate.setHours(hour, minute, 0, 0);
  if (candidate.getTime() <= from.getTime()) candidate.setDate(candidate.getDate() + 7);
  return candidate.toISOString();
}
function nextMonthly(dayOfMonth: number, hour: number, from = new Date()): string {
  const candidate = new Date(from.getFullYear(), from.getMonth(), dayOfMonth, hour, 0, 0, 0);
  if (candidate.getTime() <= from.getTime()) candidate.setMonth(candidate.getMonth() + 1);
  return candidate.toISOString();
}
function advanceReminder(rec: Recurrence, previousIso: string, now: Date): string | null {
  let next = nextOccurrenceDateTime(rec, previousIso);
  let guard = 0;
  while (next && new Date(next).getTime() <= now.getTime() && guard < 10_000) {
    next = nextOccurrenceDateTime(rec, next);
    guard += 1;
  }
  return next;
}

export async function ensureGeneratedReminders(ownerId: string): Promise<void> {
  const { getSetting, setSetting } = await import('./db');
  if (await getSetting<boolean>(ownerId, SEEDED_FLAG)) return;
  const existing = await db.reminders.where('ownerId').equals(ownerId).toArray();
  const existingIds = new Set(existing.map((r) => r.id));
  const now = nowIso();
  const defaults: Reminder[] = [
    {
      id: `rem_${ownerId}_daily_plan`, createdAt: now, updatedAt: now, deletedAt: null,
      title: 'Morning planning', note: 'Set your intention and top priorities for the day.',
      remindAt: nextDaily(8, 0), recurrence: { freq: 'daily', interval: 1 }, category: 'planning', linkedId: null, enabled: true, lastFiredAt: null,
    },
    {
      id: `rem_${ownerId}_evening_reflection`, createdAt: now, updatedAt: now, deletedAt: null,
      title: 'Evening reflection', note: 'Close the day: wins, lessons and open loops.',
      remindAt: nextDaily(21, 0), recurrence: { freq: 'daily', interval: 1 }, category: 'reflection', linkedId: null, enabled: true, lastFiredAt: null,
    },
    {
      id: `rem_${ownerId}_weekly_review`, createdAt: now, updatedAt: now, deletedAt: null,
      title: 'Weekly review', note: 'Review the week, commitments, priorities and the week ahead.',
      remindAt: nextWeekly(5, 16, 0), recurrence: { freq: 'weekly', interval: 1 }, category: 'weekly_review', linkedId: null, enabled: true, lastFiredAt: null,
    },
    {
      id: `rem_${ownerId}_monthly_review`, createdAt: now, updatedAt: now, deletedAt: null,
      title: 'Monthly review', note: 'Step back: review the month, goals and next month’s intent.',
      remindAt: nextMonthly(1, 9), recurrence: { freq: 'monthly', interval: 1 }, category: 'monthly_review', linkedId: null, enabled: true, lastFiredAt: null,
    },
  ];
  for (const rem of defaults) {
    if (!existingIds.has(rem.id)) await saveRecord('reminders', rem as any, ownerId, { queue: false, silent: true });
  }
  await setSetting(ownerId, SEEDED_FLAG, true);
}

function inQuietHours(start: string, end: string, now: Date): boolean {
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  const mins = now.getHours() * 60 + now.getMinutes();
  const s = (sh || 0) * 60 + (sm || 0);
  const e = (eh || 0) * 60 + (em || 0);
  if (s === e) return false;
  if (s < e) return mins >= s && mins < e;
  return mins >= s || mins < e;
}

function prefsAllowed(category: ReminderCategory): { inApp: boolean; browser: boolean } {
  const prefs = useAuthStore.getState().preferences.notifications;
  const categoryOn = prefs.categories?.[category] !== false;
  return { inApp: Boolean(prefs.inApp) && categoryOn, browser: Boolean(prefs.browser) && categoryOn };
}

async function showBrowserNotification(title: string, body: string, tag: string): Promise<void> {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const options: NotificationOptions = { body, tag, icon: `${(import.meta as any).env?.BASE_URL ?? '/'}icons/icon-192.png`, badge: `${(import.meta as any).env?.BASE_URL ?? '/'}icons/icon-192.png` };
    if ('serviceWorker' in navigator) {
      const reg = await Promise.race([navigator.serviceWorker.ready, new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500))]);
      if (reg && 'showNotification' in reg) { await reg.showNotification(title, options); return; }
    }
    new Notification(title, options);
  } catch { /* ignore */ }
}

async function createNotification(ownerId: string, input: { key: string; title: string; body: string; category: ReminderCategory; kind: AppNotification['kind']; linkedId: string | null; scheduledFor: string }): Promise<boolean> {
  const existing = await db.notifications.where('key').equals(input.key).filter((n) => n.ownerId === ownerId).first();
  if (existing) return false;
  const allowed = prefsAllowed(input.category);
  if (!allowed.inApp && !allowed.browser) return false;
  const row: AppNotification = {
    id: `ntf_${input.key.replace(/[^a-zA-Z0-9:_-]/g, '_')}`,
    ownerId, key: input.key, title: input.title, body: input.body, category: input.category, kind: input.kind,
    linkedId: input.linkedId, createdAt: nowIso(), scheduledFor: input.scheduledFor, readAt: null, snoozedUntil: null, dismissedAt: null,
    inApp: allowed.inApp,
  };
  await db.notifications.put(row);
  if (allowed.inApp) emitDataChange(ownerId, ['notifications']);
  if (allowed.browser) void showBrowserNotification(row.title, row.body, row.key);
  return allowed.inApp;
}

export async function runNotificationTick(ownerId: string): Promise<void> {
  if (!db.isOpen()) return;
  const now = new Date();
  const nowMs = now.getTime();
  const today = todayStr();
  const prefs = useAuthStore.getState().preferences.notifications;
  // Quiet hours defer the whole tick so due reminders/notifications reappear after the window.
  if (prefs.quietHours?.enabled && inQuietHours(prefs.quietHours.start, prefs.quietHours.end, now)) return;

  // 1. Reminders
  const reminders = (await db.reminders.where('ownerId').equals(ownerId).toArray()).filter((r) => !r.deletedAt && r.enabled);
  for (const rem of reminders) {
    const remindMs = new Date(rem.remindAt).getTime();
    if (!Number.isFinite(remindMs) || remindMs > nowMs) continue;
    // Don't fire very stale reminders long after their time (e.g. app opened weeks later)
    const fired = await createNotification(ownerId, {
      key: `rem:${rem.id}:${rem.remindAt}`, title: rem.title, body: rem.note || 'Reminder', category: rem.category, kind: 'reminder', linkedId: rem.id, scheduledFor: rem.remindAt,
    });
    const patch: Partial<Reminder> = { lastFiredAt: nowIso() };
    if (rem.recurrence) {
      const next = advanceReminder(rem.recurrence, rem.remindAt, now);
      if (next) patch.remindAt = next; else patch.enabled = false;
    } else {
      patch.enabled = false;
    }
    await saveRecord('reminders', { ...rem, ...patch } as any, ownerId, { silent: true });
    void fired;
  }

  // 2. Due tasks
  const tasks = (await db.tasks.where('ownerId').equals(ownerId).toArray()).filter((t) => !t.deletedAt);
  for (const t of tasks) {
    if (!t.dueDate || t.status === 'completed' || t.status === 'cancelled') continue;
    if (t.dueDate > today) continue;
    const when = t.dueDate === today ? (t.dueTime ? atLocal(today, Number(t.dueTime.split(':')[0]) || 9, Number(t.dueTime.split(':')[1]) || 0) : atLocal(today, 9, 0)) : atLocal(t.dueDate, 9, 0);
    if (new Date(when).getTime() > nowMs) continue;
    await createNotification(ownerId, {
      key: `task:${t.id}:${t.dueDate}`, title: t.dueDate < today ? 'Task overdue' : 'Task due today', body: t.title,
      category: 'task', kind: 'task', linkedId: t.id, scheduledFor: when,
    });
  }

  // 3. Commitments expected / follow-up
  const commitments = (await db.commitments.where('ownerId').equals(ownerId).toArray()).filter((c) => !c.deletedAt && c.status === 'open');
  for (const c of commitments) {
    const dates = [
      c.expectedDate && c.expectedDate <= today ? { d: c.expectedDate, label: c.madeBy === 'me' ? 'Commitment due' : 'Expected from ' + (c.person || 'someone') } : null,
      c.followUpDate && c.followUpDate <= today ? { d: c.followUpDate, label: 'Commitment follow-up' } : null,
    ].filter(Boolean) as { d: string; label: string }[];
    for (const item of dates) {
      await createNotification(ownerId, {
        key: `commitment:${c.id}:${item.d}:${item.label}`, title: item.label, body: `${c.person ? c.person + ' — ' : ''}${c.description}`,
        category: 'commitment', kind: 'commitment', linkedId: c.id, scheduledFor: atLocal(item.d, 9, 0),
      });
    }
  }

  // 4. Goal target dates
  const goals = (await db.goals.where('ownerId').equals(ownerId).toArray()).filter((g) => !g.deletedAt && g.status === 'active' && g.targetDate);
  for (const g of goals) {
    if ((g.targetDate as string) > today) continue;
    await createNotification(ownerId, {
      key: `goal:${g.id}:${g.targetDate}`, title: (g.targetDate as string) < today ? 'Goal target date passed' : 'Goal target date today',
      body: g.title, category: 'goal', kind: 'goal', linkedId: g.id, scheduledFor: atLocal(g.targetDate as string, 9, 0),
    });
  }

  // 5. Wake snoozed notifications and re-alert
  const snoozed = (await db.notifications.where('ownerId').equals(ownerId).toArray()).filter((n) => n.snoozedUntil && new Date(n.snoozedUntil).getTime() <= nowMs && !n.dismissedAt);
  for (const n of snoozed) {
    await db.notifications.put({ ...n, snoozedUntil: null });
    const allowed = prefsAllowed(n.category);
    if (allowed.browser) void showBrowserNotification(n.title, n.body, n.key);
    emitDataChange(ownerId, ['notifications']);
  }
}

export async function markNotificationRead(ownerId: string, id: string, read = true): Promise<void> {
  const n = await db.notifications.get(id);
  if (!n || n.ownerId !== ownerId) return;
  await db.notifications.put({ ...n, readAt: read ? nowIso() : null });
  emitDataChange(ownerId, ['notifications']);
}
export async function markAllNotificationsRead(ownerId: string): Promise<void> {
  const rows = await db.notifications.where('ownerId').equals(ownerId).toArray();
  await db.notifications.bulkPut(rows.filter((n) => !n.readAt).map((n) => ({ ...n, readAt: nowIso() })));
  emitDataChange(ownerId, ['notifications']);
}
export async function dismissNotification(ownerId: string, id: string): Promise<void> {
  const n = await db.notifications.get(id);
  if (!n || n.ownerId !== ownerId) return;
  await db.notifications.put({ ...n, dismissedAt: nowIso() });
  emitDataChange(ownerId, ['notifications']);
}
export async function snoozeNotification(ownerId: string, id: string, minutes = 30): Promise<void> {
  const n = await db.notifications.get(id);
  if (!n || n.ownerId !== ownerId) return;
  await db.notifications.put({ ...n, snoozedUntil: addMinutes(new Date(), minutes).toISOString() });
  emitDataChange(ownerId, ['notifications']);
}
export async function clearNotificationsForLinked(ownerId: string, kind: AppNotification['kind'], linkedId: string): Promise<void> {
  const rows = await db.notifications.where('ownerId').equals(ownerId).toArray();
  const ids = rows.filter((n) => n.kind === kind && n.linkedId === linkedId).map((n) => n.id);
  if (!ids.length) return;
  await db.notifications.bulkDelete(ids);
  emitDataChange(ownerId, ['notifications']);
}

export async function requestBrowserNotifications(): Promise<NotificationPermission> {
  if (typeof Notification === 'undefined') return 'denied';
  if (Notification.permission === 'granted' || Notification.permission === 'denied') return Notification.permission;
  return Notification.requestPermission();
}

// ---------- scheduler lifecycle ----------
let tickTimer: ReturnType<typeof setInterval> | null = null;
let tickOwner: string | null = null;

export function startNotificationScheduler(ownerId: string): void {
  stopNotificationScheduler();
  tickOwner = ownerId;
  const run = () => {
    if (tickOwner !== ownerId) return;
    void runNotificationTick(ownerId).catch((err) => console.error('notification tick failed', err));
  };
  run();
  tickTimer = setInterval(run, 20_000);
}

export function stopNotificationScheduler(): void {
  if (tickTimer) clearInterval(tickTimer);
  tickTimer = null; tickOwner = null;
}

export function activeNotifications(notifications: AppNotification[]): AppNotification[] {
  const now = Date.now();
  return notifications.filter((n) => n.inApp !== false && !n.dismissedAt && (!n.snoozedUntil || new Date(n.snoozedUntil).getTime() <= now));
}

void addDays; void toDateStr;
