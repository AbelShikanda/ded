import type { Commitment, CommitmentMadeBy, CommitmentStatus } from '@ded/shared';
import { nowIso, type StoredCommitment } from '../../lib/db';
import { newId } from '../../lib/ids';
import { saveRecord } from '../../lib/records';
import { clearNotificationsForLinked } from '../../lib/notifications';
import { todayStr } from '../../lib/dates';
import { createTask, type TaskInput } from '../tasks/model';

export interface CommitmentInput {
  description: string; person?: string; organization?: string; madeBy?: CommitmentMadeBy;
  expectedDate?: string | null; followUpDate?: string | null; notes?: string; entryIds?: string[]; taskIds?: string[];
}

export async function createCommitment(ownerId: string, input: CommitmentInput): Promise<StoredCommitment> {
  const now = nowIso();
  const c: Commitment = {
    id: newId('cmt'), createdAt: now, updatedAt: now, deletedAt: null,
    description: input.description.trim(), person: input.person ?? '', organization: input.organization ?? '', madeBy: input.madeBy ?? 'me',
    expectedDate: input.expectedDate ?? null, status: 'open', followUpDate: input.followUpDate ?? null, notes: input.notes ?? '',
    entryIds: input.entryIds ?? [], taskIds: input.taskIds ?? [], history: [{ at: now, action: 'created' }],
  };
  return saveRecord('commitments', c as any, ownerId);
}

export async function updateCommitment(ownerId: string, c: StoredCommitment, patch: Partial<Commitment>, detail?: string): Promise<StoredCommitment> {
  const now = nowIso();
  const historyPatch = [...(c.history ?? [])];
  if (patch.status && patch.status !== c.status) historyPatch.push({ at: now, action: `marked_${patch.status}` });
  if (detail) historyPatch.push({ at: now, action: 'updated', detail });
  const history = patch.history ?? historyPatch;
  const saved = await saveRecord('commitments', { ...c, ...patch, history } as any, ownerId);
  const datesChanged = (patch.expectedDate !== undefined && patch.expectedDate !== c.expectedDate) || (patch.followUpDate !== undefined && patch.followUpDate !== c.followUpDate);
  const statusChanged = patch.status !== undefined && patch.status !== c.status;
  if (datesChanged || statusChanged || (patch.deletedAt && !c.deletedAt)) {
    await clearNotificationsForLinked(ownerId, 'commitment', c.id);
  }
  return saved;
}

export async function setCommitmentStatus(ownerId: string, c: StoredCommitment, status: CommitmentStatus): Promise<StoredCommitment> {
  if (c.status === status) return c;
  const now = nowIso();
  const saved = await saveRecord('commitments', { ...c, status, history: [...(c.history ?? []), { at: now, action: `marked_${status}` }] } as any, ownerId);
  await clearNotificationsForLinked(ownerId, 'commitment', c.id);
  return saved;
}

export function commitmentToTaskInput(c: Commitment, fallbackDate = todayStr()): TaskInput {
  const prefix = c.madeBy === 'me' ? 'Deliver: ' : 'Follow up: ';
  return {
    title: `${prefix}${c.description}`,
    description: [c.person, c.organization, c.notes].filter(Boolean).join(' · '),
    dueDate: c.followUpDate ?? c.expectedDate ?? fallbackDate,
  };
}

export async function convertCommitmentToTask(ownerId: string, c: StoredCommitment, fallbackDate = todayStr()): Promise<{ task: Awaited<ReturnType<typeof createTask>>; commitment: StoredCommitment }> {
  const task = await createTask(ownerId, commitmentToTaskInput(c, fallbackDate));
  const taskIds = [...(c.taskIds ?? [])];
  if (!taskIds.includes(task.id)) taskIds.push(task.id);
  const commitment = await updateCommitment(ownerId, c, { taskIds }, `Task created: ${task.title}`);
  return { task, commitment };
}
