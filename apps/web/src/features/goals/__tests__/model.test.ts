import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AppNotification } from '../../../lib/db';
import { db, nowIso } from '../../../lib/db';
import { addGoalUpdate, createGoal, milestoneProgress, setGoalStatus, updateGoal } from '../model';

let seq = 0;
function owner(): string {
  seq += 1;
  return `goal_model_owner_${Date.now()}_${seq}`;
}
async function putNotification(ownerId: string, id: string, kind: AppNotification['kind'], linkedId: string) {
  const now = nowIso();
  await db.notifications.put({
    id, ownerId, key: `test:${ownerId}:${id}`, title: 'Linked', body: 'Body', category: 'goal', kind,
    linkedId, createdAt: now, scheduledFor: now, readAt: null, snoozedUntil: null, dismissedAt: null,
  });
}
async function notificationsFor(ownerId: string) {
  return db.notifications.where('ownerId').equals(ownerId).toArray();
}

beforeEach(async () => { if (!db.isOpen()) await db.open(); });

describe('goal model', () => {
  it('derives progress from milestones unless explicitly overridden', async () => {
    const uid = owner();
    const goal = await createGoal(uid, {
      title: '  Launch beta  ', description: 'Public release', category: 'Work', targetDate: '2027-03-01',
      milestones: [
        { id: 'm1', title: 'Onboarding', done: true, dueDate: null },
        { id: 'm2', title: 'Billing', done: false, dueDate: null },
      ],
    });
    expect(goal).toMatchObject({ title: 'Launch beta', status: 'active', progress: 50 });
    expect(milestoneProgress(goal)).toBe(50);

    const allDone = goal.milestones.map((m) => ({ ...m, done: true }));
    const derived = await updateGoal(uid, goal, { milestones: allDone });
    expect(derived.progress).toBe(100);

    const explicit = await updateGoal(uid, derived, {
      milestones: allDone, progress: 40,
    });
    expect(explicit.progress).toBe(40);
  });

  it('logs clamped progress updates', async () => {
    const uid = owner();
    const goal = await createGoal(uid, { title: 'Write book', milestones: [{ id: 'm1', title: 'Outline', done: false, dueDate: null }] });
    const high = await addGoalUpdate(uid, goal, '  Finished outline  ', 120);
    expect(high.progress).toBe(100);
    expect(high.updates.at(-1)).toMatchObject({ text: 'Finished outline', progress: 100 });
    const low = await addGoalUpdate(uid, high, 'Reset scope', -5);
    expect(low.progress).toBe(0);
    expect(low.updates).toHaveLength(2);
  });

  it('completes at 100, recomputes milestone progress on reopen and clears stale notifications', async () => {
    const uid = owner();
    const goal = await createGoal(uid, {
      title: 'Hire designer', targetDate: '2026-12-18',
      milestones: [
        { id: 'm1', title: 'Portfolio', done: true, dueDate: null },
        { id: 'm2', title: 'Interview', done: false, dueDate: null },
      ],
    });
    await putNotification(uid, 'n1', 'goal', goal.id);
    const completed = await setGoalStatus(uid, goal, 'completed');
    expect(completed).toMatchObject({ status: 'completed', progress: 100 });
    expect(await notificationsFor(uid)).toHaveLength(0);

    const reopened = await setGoalStatus(uid, completed, 'active');
    expect(reopened).toMatchObject({ status: 'active', progress: 50 });

    await putNotification(uid, 'n2', 'goal', goal.id);
    const moved = await updateGoal(uid, reopened, { targetDate: '2027-01-15' }, 'extended');
    expect(await notificationsFor(uid)).toHaveLength(0);

    await putNotification(uid, 'n3', 'goal', goal.id);
    await updateGoal(uid, moved, { deletedAt: new Date().toISOString() } as any);
    expect(await notificationsFor(uid)).toHaveLength(0);
  });
});
