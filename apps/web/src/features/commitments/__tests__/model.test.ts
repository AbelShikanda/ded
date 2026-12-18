import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AppNotification } from '../../../lib/db';
import { db, nowIso } from '../../../lib/db';
import { commitmentToTaskInput, convertCommitmentToTask, createCommitment, setCommitmentStatus, updateCommitment } from '../model';

let seq = 0;
function owner(): string {
  seq += 1;
  return `commitment_model_owner_${Date.now()}_${seq}`;
}
async function putNotification(ownerId: string, id: string, kind: AppNotification['kind'], linkedId: string) {
  const now = nowIso();
  await db.notifications.put({
    id, ownerId, key: `test:${ownerId}:${id}`, title: 'Linked', body: 'Body', category: 'commitment', kind,
    linkedId, createdAt: now, scheduledFor: now, readAt: null, snoozedUntil: null, dismissedAt: null,
  });
}
async function notificationsFor(ownerId: string) {
  return db.notifications.where('ownerId').equals(ownerId).toArray();
}

beforeEach(async () => { if (!db.isOpen()) await db.open(); });

describe('commitment model', () => {
  it('records creation, field updates and status transitions in history', async () => {
    const uid = owner();
    const c = await createCommitment(uid, {
      description: '  Send the proposal  ', person: 'Maya', organization: 'Acme', madeBy: 'them',
      expectedDate: '2026-12-21', followUpDate: '2026-12-19', notes: 'Pricing first',
    });
    expect(c).toMatchObject({ description: 'Send the proposal', person: 'Maya', organization: 'Acme', madeBy: 'them', status: 'open', taskIds: [] });
    expect(c.history.map((h) => h.action)).toEqual(['created']);

    const fulfilled = await updateCommitment(uid, c, { status: 'fulfilled', notes: 'Signed' });
    expect(fulfilled.status).toBe('fulfilled');
    expect(fulfilled.notes).toBe('Signed');
    expect(fulfilled.history.map((h) => h.action)).toEqual(['created', 'marked_fulfilled']);

    const repeated = await setCommitmentStatus(uid, fulfilled, 'fulfilled');
    expect(repeated).toBe(fulfilled);
    expect((await db.commitments.get(c.id))?.history).toHaveLength(2);

    const reopened = await setCommitmentStatus(uid, fulfilled, 'open');
    expect(reopened.history.at(-1)?.action).toBe('marked_open');
  });

  it('converts a commitment into a task and links both records', async () => {
    const uid = owner();
    const mine = await createCommitment(uid, {
      description: 'Send pricing', person: 'Maya', organization: 'Acme', madeBy: 'me',
      expectedDate: '2026-12-21', notes: 'Include tiers',
    });
    const { task, commitment } = await convertCommitmentToTask(uid, mine, '2026-12-18');
    expect(task).toMatchObject({
      title: 'Deliver: Send pricing', description: 'Maya · Acme · Include tiers', dueDate: '2026-12-21',
      status: 'not_started', goalId: null, entryId: null,
    });
    expect(commitment.taskIds).toEqual([task.id]);
    expect(commitment.history.at(-1)).toMatchObject({ action: 'updated', detail: `Task created: ${task.title}` });

    const theirs = await createCommitment(uid, { description: 'Share timeline', madeBy: 'them' });
    expect(commitmentToTaskInput(theirs, '2026-12-18')).toMatchObject({ title: 'Follow up: Share timeline', dueDate: '2026-12-18' });
    const second = await convertCommitmentToTask(uid, theirs, '2026-12-18');
    expect(second.task.title).toBe('Follow up: Share timeline');
  });

  it('clears stale linked notifications when dates, status or deletion change', async () => {
    const uid = owner();
    const c = await createCommitment(uid, { description: 'Confirm workshop', expectedDate: '2026-12-18' });
    await putNotification(uid, 'n1', 'commitment', c.id);
    const rescheduled = await updateCommitment(uid, c, { followUpDate: '2026-12-20' }, 'follow-up added');
    expect(await notificationsFor(uid)).toHaveLength(0);

    await putNotification(uid, 'n2', 'commitment', c.id);
    await updateCommitment(uid, rescheduled, { notes: 'No date change' }, 'notes');
    expect(await notificationsFor(uid)).toHaveLength(1);

    await setCommitmentStatus(uid, rescheduled, 'cancelled');
    expect(await notificationsFor(uid)).toHaveLength(0);

    await putNotification(uid, 'n3', 'commitment', c.id);
    await updateCommitment(uid, rescheduled, { deletedAt: new Date().toISOString() } as any, 'deleted');
    expect(await notificationsFor(uid)).toHaveLength(0);
  });
});
