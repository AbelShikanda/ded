import type { Goal, GoalMilestone, GoalStatus } from '@ded/shared';
import { nowIso, type StoredGoal } from '../../lib/db';
import { newId } from '../../lib/ids';
import { saveRecord } from '../../lib/records';
import { clearNotificationsForLinked } from '../../lib/notifications';

export interface GoalInput {
  title: string; description?: string; category?: string; startDate?: string | null; targetDate?: string | null;
  milestones?: GoalMilestone[]; entryIds?: string[];
}

export function milestoneProgress(goal: Pick<Goal, 'milestones'>): number | null {
  const ms = goal.milestones ?? [];
  if (!ms.length) return null;
  return Math.round((ms.filter((m) => m.done).length / ms.length) * 100);
}

export async function createGoal(ownerId: string, input: GoalInput): Promise<StoredGoal> {
  const now = nowIso();
  const milestones = input.milestones ?? [];
  const progress = milestones.length ? Math.round((milestones.filter((m) => m.done).length / milestones.length) * 100) : 0;
  const g: Goal = {
    id: newId('goal'), createdAt: now, updatedAt: now, deletedAt: null,
    title: input.title.trim(), description: input.description ?? '', category: input.category ?? 'General',
    startDate: input.startDate ?? null, targetDate: input.targetDate ?? null, status: 'active', progress,
    milestones, entryIds: input.entryIds ?? [], updates: [],
  };
  return saveRecord('goals', g as any, ownerId);
}

export async function updateGoal(ownerId: string, g: StoredGoal, patch: Partial<Goal>, updateText?: string): Promise<StoredGoal> {
  const now = nowIso();
  const next: any = { ...g, ...patch };
  if (patch.milestones && patch.progress === undefined) {
    const auto = milestoneProgress({ milestones: patch.milestones });
    if (auto !== null) next.progress = auto;
  }
  if (updateText && updateText.trim()) {
    next.updates = [...(g.updates ?? []), { at: now, text: updateText.trim(), progress: next.progress ?? g.progress }];
  }
  const saved = await saveRecord('goals', next as any, ownerId);
  const targetChanged = patch.targetDate !== undefined && patch.targetDate !== g.targetDate;
  const statusChanged = patch.status !== undefined && patch.status !== g.status;
  if (targetChanged || statusChanged || (patch.deletedAt && !g.deletedAt)) {
    await clearNotificationsForLinked(ownerId, 'goal', g.id);
  }
  return saved;
}

export async function addGoalUpdate(ownerId: string, g: StoredGoal, text: string, progress?: number): Promise<StoredGoal> {
  const now = nowIso();
  const nextProgress = progress !== undefined ? Math.max(0, Math.min(100, progress)) : g.progress;
  return saveRecord('goals', { ...g, progress: nextProgress, updates: [...(g.updates ?? []), { at: now, text: text.trim(), progress: nextProgress }] } as any, ownerId);
}

export async function setGoalStatus(ownerId: string, g: StoredGoal, status: GoalStatus): Promise<StoredGoal> {
  if (g.status === status) return g;
  const patch: Partial<Goal> = { status };
  if (status === 'completed') patch.progress = 100;
  else if (g.status === 'completed') {
    const auto = milestoneProgress(g);
    if (auto !== null) patch.progress = auto;
  }
  const saved = await saveRecord('goals', { ...g, ...patch } as any, ownerId);
  await clearNotificationsForLinked(ownerId, 'goal', g.id);
  return saved;
}
