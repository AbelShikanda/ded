import type { DiaryEntry, Recurrence, Task, TaskPriority, TaskStatus } from '@ded/shared';
import { nowIso, type StoredTask } from '../../lib/db';
import { newId } from '../../lib/ids';
import { saveRecord } from '../../lib/records';
import { nextOccurrenceDate, todayStr } from '../../lib/dates';
import { clearNotificationsForLinked } from '../../lib/notifications';

export interface TaskInput {
  title: string;
  description?: string;
  dueDate?: string | null;
  dueTime?: string | null;
  priority?: TaskPriority;
  category?: string;
  tags?: string[];
  subtasks?: Task['subtasks'];
  attachments?: Task['attachments'];
  entryId?: string | null;
  goalId?: string | null;
  recurrence?: Recurrence | null;
}

export async function createTask(ownerId: string, input: TaskInput): Promise<StoredTask> {
  const now = nowIso();
  const task: Task = {
    id: newId('tsk'), createdAt: now, updatedAt: now, deletedAt: null,
    title: input.title.trim(), description: input.description ?? '', dueDate: input.dueDate ?? null, dueTime: input.dueTime ?? null,
    priority: input.priority ?? 'medium', status: 'not_started', category: input.category ?? 'General', tags: input.tags ?? [],
    subtasks: input.subtasks ?? [], attachments: input.attachments ?? [], entryId: input.entryId ?? null, goalId: input.goalId ?? null,
    recurrence: input.recurrence ?? null, completedAt: null, history: [{ at: now, action: 'created' }],
  };
  return saveRecord('tasks', task as any, ownerId);
}

export async function updateTask(ownerId: string, task: StoredTask, patch: Partial<Task>, detail?: string): Promise<StoredTask> {
  const now = nowIso();
  const history = patch.history ?? [...(task.history ?? []), ...(detail ? [{ at: now, action: 'updated', detail }] : [])];
  const saved = await saveRecord('tasks', { ...task, ...patch, history } as any, ownerId);
  const dueChanged = patch.dueDate !== undefined && patch.dueDate !== task.dueDate;
  const statusChanged = patch.status !== undefined && patch.status !== task.status;
  if (dueChanged || statusChanged || (patch.deletedAt && !task.deletedAt)) {
    await clearNotificationsForLinked(ownerId, 'task', task.id);
  }
  return saved;
}

/** Toggle completion; recurring tasks spawn their next occurrence when completed. */
export async function setTaskCompleted(ownerId: string, task: StoredTask, done: boolean): Promise<StoredTask> {
  if (done && task.status === 'completed') return task;
  const now = nowIso();
  const history = [...(task.history ?? []), { at: now, action: done ? 'completed' : 'reopened' }];
  const patch: Partial<Task> = { status: done ? 'completed' : 'not_started', completedAt: done ? now : null, history };
  const saved = await saveRecord('tasks', { ...task, ...patch } as any, ownerId);
  if (done) await clearNotificationsForLinked(ownerId, 'task', task.id);
  if (done && task.recurrence && task.recurrence.freq) {
    const base = task.dueDate ?? todayStr();
    const next = nextOccurrenceDate(task.recurrence, base);
    if (next) {
      const clone: Task = {
        ...task, id: newId('tsk'), createdAt: now, updatedAt: now, deletedAt: null, status: 'not_started', completedAt: null,
        dueDate: next, subtasks: (task.subtasks ?? []).map((s) => ({ ...s, id: newId('sub'), done: false })),
        history: [{ at: now, action: 'created', detail: `Recurring next occurrence from “${task.title}”` }],
      };
      await saveRecord('tasks', clone as any, ownerId);
    }
  }
  return saved;
}

export async function updateTaskStatus(ownerId: string, task: StoredTask, status: TaskStatus): Promise<StoredTask> {
  if (task.status === status) return task;
  const now = nowIso();
  const saved = await saveRecord('tasks', { ...task, status, completedAt: status === 'completed' ? (task.completedAt ?? now) : null, history: [...(task.history ?? []), { at: now, action: 'status_changed', detail: status.replace('_', ' ') }] } as any, ownerId);
  if (status === 'completed' || status === 'cancelled' || task.status === 'completed' || task.status === 'cancelled') {
    await clearNotificationsForLinked(ownerId, 'task', task.id);
  }
  return saved;
}

export function taskPriorityLabel(p: TaskPriority): string { return { low: 'Low', medium: 'Medium', high: 'High', urgent: 'Urgent' }[p] ?? p; }
export function taskStatusLabel(s: TaskStatus): string { return { not_started: 'Not started', in_progress: 'In progress', waiting: 'Waiting', completed: 'Completed', cancelled: 'Cancelled' }[s] ?? s; }
export function isTaskOpen(t: Task): boolean { return t.status !== 'completed' && t.status !== 'cancelled'; }
export function entryToTaskInput(entry: DiaryEntry, date: string | null): TaskInput {
  return { title: entry.title || 'Follow up from entry', description: entry.contentText.slice(0, 500), dueDate: date, entryId: entry.id };
}
