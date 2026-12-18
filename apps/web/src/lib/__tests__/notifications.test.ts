import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppNotification } from '../db';
import { db, nowIso } from '../db';
import { activeNotifications, clearNotificationsForLinked, dismissNotification, markAllNotificationsRead, markNotificationRead, runNotificationTick, snoozeNotification } from '../notifications';
import { useAuthStore } from '../../state/auth';

const initialPrefs = structuredClone(useAuthStore.getState().preferences);
let ownerSeq = 0;
let delivered: { title: string; options?: NotificationOptions }[] = [];

function owner(): string {
  ownerSeq += 1;
  return `notif_test_owner_${Date.now()}_${ownerSeq}`;
}
function patchNotifications(patch: Record<string, any>) {
  const current = useAuthStore.getState().preferences;
  useAuthStore.setState({
    preferences: {
      ...current,
      notifications: {
        ...current.notifications,
        ...patch,
        quietHours: { ...current.notifications.quietHours, ...(patch.quietHours ?? {}) },
        categories: { ...current.notifications.categories, ...(patch.categories ?? {}) },
      },
    },
  });
}
class FakeNotification {
  static permission = 'granted' as NotificationPermission;
  constructor(title: string, options?: NotificationOptions) { delivered.push({ title, options }); }
}
function installBrowserNotification() {
  vi.stubGlobal('Notification', FakeNotification);
  vi.stubGlobal('navigator', {});
}
async function putReminder(ownerId: string, id: string, remindAt: string, extra: Record<string, any> = {}) {
  const now = nowIso();
  await db.reminders.put({
    id, ownerId, createdAt: now, updatedAt: now, deletedAt: null, serverVersion: 0,
    title: 'Planning nudge', note: 'Plan the day', remindAt, recurrence: null, category: 'planning',
    linkedId: null, enabled: true, lastFiredAt: null, ...extra,
  } as any);
}
async function putTask(ownerId: string, id: string, extra: Record<string, any> = {}) {
  const now = nowIso();
  await db.tasks.put({
    id, ownerId, createdAt: now, updatedAt: now, deletedAt: null, serverVersion: 0,
    title: 'Send the report', description: '', dueDate: '2026-12-18', dueTime: null, priority: 'medium',
    status: 'not_started', category: 'General', tags: [], subtasks: [], attachments: [], entryId: null,
    goalId: null, recurrence: null, completedAt: null, history: [], ...extra,
  } as any);
}
async function putNotification(ownerId: string, id: string, extra: Partial<AppNotification> = {}) {
  const now = nowIso();
  const row: AppNotification = {
    id, ownerId, key: `test:${id}`, title: 'Test nudge', body: 'Body', category: 'custom', kind: 'reminder',
    linkedId: null, createdAt: now, scheduledFor: now, readAt: null, snoozedUntil: null, dismissedAt: null, ...extra,
  };
  await db.notifications.put(row);
}
async function notificationsFor(ownerId: string) {
  return db.notifications.where('ownerId').equals(ownerId).toArray();
}
async function remindersFor(ownerId: string) {
  return db.reminders.where('ownerId').equals(ownerId).toArray();
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 18, 10, 0, 0));
  if (!db.isOpen()) await db.open();
  useAuthStore.setState({ preferences: structuredClone(initialPrefs) });
  delivered = [];
});

afterEach(() => {
  useAuthStore.setState({ preferences: structuredClone(initialPrefs) });
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('notification ticks', () => {
  it('fires a due recurring reminder once and advances without drifting its planned time', async () => {
    const uid = owner();
    const remindAt = new Date(2026, 11, 18, 8, 0, 0).toISOString();
    await putReminder(uid, 'rem_daily', remindAt, { recurrence: { freq: 'daily', interval: 1 }, title: 'Morning planning' });
    vi.setSystemTime(new Date(2026, 11, 18, 8, 5, 0));

    await runNotificationTick(uid);
    let rows = await notificationsFor(uid);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ key: `rem:rem_daily:${remindAt}`, kind: 'reminder', category: 'planning', linkedId: 'rem_daily', title: 'Morning planning' });

    let reminder = (await remindersFor(uid))[0];
    const next = new Date(reminder.remindAt);
    expect(next.getDate()).toBe(19);
    expect(next.getHours()).toBe(8);
    expect(next.getMinutes()).toBe(0);
    expect(reminder.lastFiredAt).toBe(nowIso());

    await runNotificationTick(uid);
    expect(await notificationsFor(uid)).toHaveLength(1);

    // Opening the app days later catches up to the next future occurrence in one tick.
    vi.setSystemTime(new Date(2026, 11, 21, 9, 0, 0));
    await runNotificationTick(uid);
    rows = await notificationsFor(uid);
    expect(rows).toHaveLength(2);
    reminder = (await remindersFor(uid))[0];
    const caughtUp = new Date(reminder.remindAt);
    expect(caughtUp.getDate()).toBe(22);
    expect(caughtUp.getHours()).toBe(8);
    expect(caughtUp.getMinutes()).toBe(0);
  });

  it('disables one-time reminders after firing and respects disabled categories', async () => {
    const uid = owner();
    await putReminder(uid, 'rem_once', new Date(2026, 11, 18, 9, 30).toISOString());
    await putReminder(uid, 'rem_reflection', new Date(2026, 11, 18, 9, 40).toISOString(), { category: 'reflection', title: 'Evening reflection' });
    patchNotifications({ categories: { reflection: false } });

    await runNotificationTick(uid);
    const notes = await notificationsFor(uid);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ linkedId: 'rem_once', category: 'planning' });
    const reminders = await remindersFor(uid);
    expect(reminders.find((r) => r.id === 'rem_once')?.enabled).toBe(false);
    expect(reminders.find((r) => r.id === 'rem_reflection')?.enabled).toBe(false);

    await runNotificationTick(uid);
    expect(await notificationsFor(uid)).toHaveLength(1);
  });

  it('defers all due notifications and browser alerts during quiet hours until the window ends', async () => {
    const uid = owner();
    installBrowserNotification();
    patchNotifications({ browser: true, quietHours: { enabled: true, start: '22:00', end: '07:00' } });
    await putReminder(uid, 'rem_late', new Date(2026, 11, 18, 22, 30).toISOString());
    await putTask(uid, 'tsk_late', { dueDate: '2026-12-18', dueTime: '14:00' });
    vi.setSystemTime(new Date(2026, 11, 18, 23, 0, 0));

    await runNotificationTick(uid);
    expect(await notificationsFor(uid)).toHaveLength(0);
    expect(delivered).toHaveLength(0);
    expect((await remindersFor(uid))[0].lastFiredAt).toBeNull();

    vi.setSystemTime(new Date(2026, 11, 19, 7, 1, 0));
    await runNotificationTick(uid);
    const notes = await notificationsFor(uid);
    expect(notes.map((n) => n.kind).sort()).toEqual(['reminder', 'task']);
    expect(delivered.map((d) => d.title).sort()).toEqual(['Planning nudge', 'Task overdue']);
  });

  it('uses browser-only delivery when in-app notifications are disabled without repeat alerts', async () => {
    const uid = owner();
    installBrowserNotification();
    patchNotifications({ inApp: false, browser: true });
    await putTask(uid, 'tsk_browser', { dueDate: '2026-12-18', dueTime: '09:00' });

    await runNotificationTick(uid);
    const rows = await notificationsFor(uid);
    expect(rows).toHaveLength(1);
    expect(rows[0].inApp).toBe(false);
    expect(activeNotifications(rows)).toHaveLength(0);
    expect(delivered).toHaveLength(1);
    expect(delivered[0].title).toBe('Task due today');

    await runNotificationTick(uid);
    expect(await notificationsFor(uid)).toHaveLength(1);
    expect(delivered).toHaveLength(1);
  });

  it('creates deduplicated due notifications for tasks, commitments and goals', async () => {
    const uid = owner();
    await putTask(uid, 'tsk_due', { dueDate: '2026-12-18', dueTime: '09:00' });
    await db.commitments.put({
      id: 'cmt_due', ownerId: uid, createdAt: nowIso(), updatedAt: nowIso(), deletedAt: null, serverVersion: 0,
      description: 'Send the contract', person: 'Maya', organization: 'Acme', madeBy: 'me', expectedDate: '2026-12-18',
      status: 'open', followUpDate: null, notes: '', entryIds: [], taskIds: [], history: [],
    } as any);
    await db.goals.put({
      id: 'goal_due', ownerId: uid, createdAt: nowIso(), updatedAt: nowIso(), deletedAt: null, serverVersion: 0,
      title: 'Launch beta', description: '', category: 'Work', startDate: null, targetDate: '2026-12-18',
      status: 'active', progress: 50, milestones: [], entryIds: [], updates: [],
    } as any);

    await runNotificationTick(uid);
    await runNotificationTick(uid);
    const notes = await notificationsFor(uid);
    expect(notes).toHaveLength(3);
    expect(notes.find((n) => n.kind === 'task')).toMatchObject({ key: 'task:tsk_due:2026-12-18', title: 'Task due today', body: 'Send the report', linkedId: 'tsk_due' });
    expect(notes.find((n) => n.kind === 'commitment')).toMatchObject({ category: 'commitment', title: 'Commitment due', linkedId: 'cmt_due' });
    expect(notes.find((n) => n.kind === 'goal')).toMatchObject({ category: 'goal', title: 'Goal target date today', body: 'Launch beta', linkedId: 'goal_due' });
  });
});

describe('notification state transitions', () => {
  it('snoozes out of the active list and wakes with a browser alert when due', async () => {
    const uid = owner();
    installBrowserNotification();
    patchNotifications({ browser: true });
    await putNotification(uid, 'ntf_snooze', { snoozedUntil: new Date(Date.now() + 30 * 60_000).toISOString(), title: 'Snoozed nudge' });
    let rows = await notificationsFor(uid);
    expect(activeNotifications(rows)).toHaveLength(0);

    vi.setSystemTime(new Date(Date.now() + 31 * 60_000));
    await runNotificationTick(uid);
    rows = await notificationsFor(uid);
    expect(rows[0].snoozedUntil).toBeNull();
    expect(activeNotifications(rows)).toHaveLength(1);
    expect(delivered).toHaveLength(1);
    expect(delivered[0].title).toBe('Snoozed nudge');
  });

  it('snoozes, reads, dismisses and clears linked notifications without touching other owners', async () => {
    const uid = owner();
    const other = owner();
    await putNotification(uid, 'ntf_actions', { kind: 'task', linkedId: 'tsk_1' });
    await putNotification(uid, 'ntf_other_link', { kind: 'task', linkedId: 'tsk_2' });
    await putNotification(other, 'ntf_other_owner', { kind: 'task', linkedId: 'tsk_1' });

    await snoozeNotification(other, 'ntf_actions', 30);
    expect((await db.notifications.get('ntf_actions'))?.snoozedUntil).toBeNull();
    await snoozeNotification(uid, 'ntf_actions', 30);
    expect((await db.notifications.get('ntf_actions'))?.snoozedUntil).toBeTruthy();
    expect(activeNotifications(await notificationsFor(uid)).map((n) => n.id)).toEqual(['ntf_other_link']);
    vi.setSystemTime(new Date(Date.now() + 31 * 60_000));

    await markNotificationRead(other, 'ntf_actions');
    expect((await db.notifications.get('ntf_actions'))?.readAt).toBeNull();
    await markNotificationRead(uid, 'ntf_actions');
    expect((await db.notifications.get('ntf_actions'))?.readAt).toBeTruthy();

    await dismissNotification(uid, 'ntf_other_link');
    expect(activeNotifications(await notificationsFor(uid)).map((n) => n.id)).toEqual(['ntf_actions']);

    await markAllNotificationsRead(uid);
    expect((await db.notifications.get('ntf_other_link'))?.readAt).toBeTruthy();
    expect((await db.notifications.get('ntf_other_owner'))?.readAt).toBeNull();

    await clearNotificationsForLinked(uid, 'task', 'tsk_1');
    const remaining = await db.notifications.where('ownerId').anyOf(uid, other).toArray();
    expect(remaining.map((n) => n.id).sort()).toEqual(['ntf_other_link', 'ntf_other_owner']);
  });
});
