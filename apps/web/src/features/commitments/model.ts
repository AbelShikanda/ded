import type { Commitment, CommitmentMadeBy, CommitmentStatus } from '@ded/shared';
import { nowIso, type StoredCommitment } from '../../lib/db';
import { newId } from '../../lib/ids';
import { saveRecord } from '../../lib/records';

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
  const history = patch.history ?? [...(c.history ?? []), ...(detail ? [{ at: now, action: 'updated', detail }] : [])];
  return saveRecord('commitments', { ...c, ...patch, history } as any, ownerId);
}

export async function setCommitmentStatus(ownerId: string, c: StoredCommitment, status: CommitmentStatus): Promise<StoredCommitment> {
  const now = nowIso();
  return saveRecord('commitments', { ...c, status, history: [...(c.history ?? []), { at: now, action: `marked_${status}` }] } as any, ownerId);
}
