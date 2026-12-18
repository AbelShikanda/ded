import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AppNotification } from '../../../lib/db';
import { db, nowIso } from '../../../lib/db';
import { createTask, entryToTaskInput, isTaskOpen, setTaskCompleted, taskPriorityLabel, taskStatusLabel, updateTask, updateTaskStatus } from '../model';

let seq = 0;
function owner(): string {
  seq += 1;
  return `task_model_owner_${Date.now()}_${seq}`;
}
async function activeTasks(ownerId: string) {
  return (await db.tasks.where('ownerId').equals(ownerId).toArray()).filter((t) => !t.deletedAt);
}
async function putNotification(ownerId: string, id: string, kind: AppNotification['kind'], linkedId: string) {
  const now = nowIso();
  await db.notifications.put({
    id, ownerId, key: `test:${ownerId}:${id}`, title: 'Linked', body: 'Body', category: 'task', kind,
    linkedId, createdAt: now, scheduledFor: now, readAt: null, snoozedUntil: null, dismissedAt: null,
  });
}
async function notificationsFor(ownerId: string) {
  return db.notifications.where('ownerId').equals(ownerId).toArray();
}

beforeEach(async () => { if (!db.isOpen()) await db.open(); });

describe('task model', () => {
  it('creates, updates and changes status with history and timestamps', async () => {
    const uid = owner();
    const task = await createTask(uid, {
      title: '  Ship the report  ', dueDate: '2026-12-18', dueTime: '09:30', priority: 'high', category: 'Work',
      tags: ['launch'], goalId: 'goal_1', subtasks: [{ id: 's1', title: 'Draft', done: false }],
    });
    expect(task).toMatchObject({ title: 'Ship the report', status: 'not_started', priority: 'high', goalId: 'goal_1', completedAt: null });
    expect(task.history).toHaveLength(1);
    expect(task.history[0].action).toBe('created');

    const updated = await updateTask(uid, task, { description: 'Board version' }, 'scope clarified');
    expect(updated.description).toBe('Board version');
    expect(updated.history).toHaveLength(2);
    expect(updated.history[1]).toMatchObject({ action: 'updated', detail: 'scope clarified' });

    const inProgress = await updateTaskStatus(uid, updated, 'in_progress');
    expect(inProgress.status).toBe('in_progress');
    expect(inProgress.completedAt).toBeNull();
    expect(inProgress.history.at(-1)).toMatchObject({ action: 'status_changed', detail: 'in progress' });
    expect(isTaskOpen(inProgress)).toBe(true);

    const same = await updateTaskStatus(uid, inProgress, 'in_progress');
    expect(same.history).toHaveLength(inProgress.history.length);

    const completed = await updateTaskStatus(uid, inProgress, 'completed');
    expect(completed.completedAt).toBeTruthy();
    expect(isTaskOpen(completed)).toBe(false);
    expect(taskPriorityLabel('urgent')).toBe('Urgent');
    expect(taskStatusLabel('waiting')).toBe('Waiting');
  });

  it('spawns exactly one next occurrence when a recurring task is completed', async () => {
    const uid = owner();
    const task = await createTask(uid, {
      title: 'Weekly review', dueDate: '2026-12-18', recurrence: { freq: 'weekly', interval: 1, until: null },
      subtasks: [{ id: 'old_sub', title: 'Collect notes', done: true }], tags: ['review'], goalId: 'goal_2',
    });

    const completed = await setTaskCompleted(uid, task, true);
    expect(completed.status).toBe('completed');
    expect(completed.completedAt).toBeTruthy();
    expect(completed.history.at(-1)?.action).toBe('completed');

    const tasks = await activeTasks(uid);
    expect(tasks).toHaveLength(2);
    const next = tasks.find((t) => t.id !== task.id)!;
    expect(next).toMatchObject({ title: 'Weekly review', status: 'not_started', dueDate: '2026-12-25', goalId: 'goal_2', recurrence: { freq: 'weekly', interval: 1, until: null } });
    expect(next.completedAt).toBeNull();
    expect(next.subtasks[0]).toMatchObject({ title: 'Collect notes', done: false });
    expect(next.subtasks[0].id).not.toBe('old_sub');
    expect(next.tags).toEqual(['review']);

    const repeated = await setTaskCompleted(uid, completed, true);
    expect(repeated.id).toBe(completed.id);
    expect(await activeTasks(uid)).toHaveLength(2);

    const reopened = await setTaskCompleted(uid, completed, false);
    expect(reopened.status).toBe('not_started');
    expect(reopened.completedAt).toBeNull();
    expect(reopened.history.at(-1)?.action).toBe('reopened');
  });

  it('does not spawn another occurrence past a recurrence until date', async () => {
    const uid = owner();
    const task = await createTask(uid, {
      title: 'Daily standup', dueDate: '2026-12-18', recurrence: { freq: 'daily', interval: 1, until: '2026-12-18' },
    });
    await setTaskCompleted(uid, task, true);
    expect(await activeTasks(uid)).toHaveLength(1);
  });

  it('clears stale linked notifications on reschedule, close and deletion but not plain edits', async () => {
    const uid = owner();
    const task = await createTask(uid, { title: 'Call Maya', dueDate: '2026-12-18' });
    await putNotification(uid, 'n1', 'task', task.id);

    const edited = await updateTask(uid, task, { description: 'Bring the contract' }, 'notes');
    expect(await notificationsFor(uid)).toHaveLength(1);

    const rescheduled = await updateTask(uid, edited, { dueDate: '2026-12-22' }, 'rescheduled');
    expect(await notificationsFor(uid)).toHaveLength(0);

    await putNotification(uid, 'n2', 'task', task.id);
    await putNotification(uid, 'other-kind', 'commitment', task.id);
    await updateTaskStatus(uid, rescheduled, 'cancelled');
    expect((await notificationsFor(uid)).map((n) => n.id)).toEqual(['other-kind']);

    await putNotification(uid, 'n3', 'task', task.id);
    await updateTask(uid, rescheduled, { deletedAt: new Date().toISOString() } as any, 'deleted');
    expect((await notificationsFor(uid)).map((n) => n.id)).toEqual(['other-kind']);
  });

  it('maps a diary entry into a linked task input', () => {
    const input = entryToTaskInput({ id: 'ent_1', title: 'Decision', contentText: 'Call the client tomorrow' } as any, '2026-12-18');
    expect(input).toEqual({ title: 'Decision', description: 'Call the client tomorrow', dueDate: '2026-12-18', entryId: 'ent_1' });
    expect(entryToTaskInput({ id: 'ent_2', title: '', contentText: 'No title' } as any, null).title).toBe('Follow up from entry');
  });
});
