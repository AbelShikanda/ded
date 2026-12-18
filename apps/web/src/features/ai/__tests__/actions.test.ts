import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ProposedAction } from '@ded/shared';
import { db, nowIso } from '../../../lib/db';
import { executeProposedAction, updateMessageActionState } from '../actions';

let seq = 0;
function owner(): string {
  seq += 1;
  return `ai_action_owner_${Date.now()}_${seq}`;
}
function action(type: ProposedAction['type'], params: Record<string, unknown>, id = `act_${Math.random().toString(36).slice(2)}`): ProposedAction {
  return { id, type, summary: `Proposed ${type}`, params, needsConfirmation: true };
}
async function seedGoal(ownerId: string, id: string, title: string, extra: Record<string, any> = {}) {
  const now = nowIso();
  await db.goals.put({
    id, ownerId, createdAt: now, updatedAt: now, deletedAt: null, serverVersion: 0,
    title, description: '', category: 'Work', startDate: null, targetDate: null, status: 'active', progress: 0,
    milestones: [], entryIds: [], updates: [], ...extra,
  } as any);
}

beforeEach(async () => { if (!db.isOpen()) await db.open(); });

describe('executeProposedAction', () => {
  it('creates owned entries, tasks, reminders and commitments from confirmed suggestions', async () => {
    const uid = owner();
    const other = owner();
    await seedGoal(uid, 'goal_own', 'Own goal');
    await seedGoal(other, 'goal_foreign', 'Foreign goal');

    const entryMsg = await executeProposedAction(uid, action('create_entry', {
      title: 'AI note', date: '2026-12-18', content: 'Line one\nLine two', tags: ['alpha'], categories: ['Work'],
    }));
    expect(entryMsg).toContain('AI note');
    const entry = (await db.entries.where('ownerId').equals(uid).toArray())[0];
    expect(entry).toMatchObject({ title: 'AI note', date: '2026-12-18', status: 'draft', mode: 'rich', contentText: 'Line one\nLine two', tags: ['alpha'] });
    expect(entry.contentHtml).toContain('Line one<br>Line two');

    const taskMsg = await executeProposedAction(uid, action('create_task', {
      title: 'Follow up', dueDate: '2026-12-20', dueTime: '09:30', priority: 'high', goalId: 'goal_own', category: 'Work', tags: ['next'],
    }));
    expect(taskMsg).toContain('Task “Follow up” created');
    const task = (await db.tasks.where('ownerId').equals(uid).toArray())[0];
    expect(task).toMatchObject({ title: 'Follow up', dueDate: '2026-12-20', dueTime: '09:30', priority: 'high', goalId: 'goal_own', status: 'not_started' });
    expect(task.history[0].detail).toMatch(/confirmed assistant suggestion/i);

    await executeProposedAction(uid, action('create_task', { title: 'Foreign link attempt', goalId: 'goal_foreign', priority: 'nonsense' }));
    const tasks = await db.tasks.where('ownerId').equals(uid).toArray();
    const second = tasks.find((t) => t.title === 'Foreign link attempt')!;
    expect(second.goalId).toBeNull();
    expect(second.priority).toBe('medium');
    expect((await db.tasks.where('ownerId').equals(other).toArray())).toHaveLength(0);

    const reminderMsg = await executeProposedAction(uid, action('create_reminder', {
      title: 'Review plans', note: 'Check priorities', date: '2026-12-21', time: '08:15', category: 'planning',
    }));
    expect(reminderMsg).toContain('Reminder “Review plans” set');
    const reminder = (await db.reminders.where('ownerId').equals(uid).toArray())[0];
    const remind = new Date(reminder.remindAt);
    expect(reminder).toMatchObject({ title: 'Review plans', note: 'Check priorities', category: 'planning', enabled: true });
    expect(remind.getDate()).toBe(21);
    expect(remind.getHours()).toBe(8);
    expect(remind.getMinutes()).toBe(15);

    const commitmentMsg = await executeProposedAction(uid, action('create_commitment', {
      description: 'Send contract', person: 'Maya', organization: 'Acme', madeBy: 'them', expectedDate: '2026-12-22',
    }));
    expect(commitmentMsg).toContain('with Maya');
    const commitment = (await db.commitments.where('ownerId').equals(uid).toArray())[0];
    expect(commitment).toMatchObject({ description: 'Send contract', person: 'Maya', organization: 'Acme', madeBy: 'them', expectedDate: '2026-12-22', status: 'open' });
  });

  it('updates goals by ID or title, clamps progress and creates deterministic reports', async () => {
    const uid = owner();
    await seedGoal(uid, 'goal_update', 'Launch beta', {
      progress: 10,
      milestones: [
        { id: 'm1', title: 'Outline', done: false, dueDate: null },
        { id: 'm2', title: 'Build', done: false, dueDate: null },
      ],
    });

    const progressMsg = await executeProposedAction(uid, action('update_goal', { goalId: 'goal_update', progress: 140, note: 'Momentum' }));
    expect(progressMsg).toContain('updated');
    let goal = await db.goals.get('goal_update') as any;
    expect(goal.progress).toBe(100);
    expect(goal.updates.at(-1)).toMatchObject({ text: 'Momentum', progress: 100 });

    await executeProposedAction(uid, action('update_goal', { goalTitle: 'launch beta', milestoneTitle: 'Outline', milestoneDone: true }));
    goal = await db.goals.get('goal_update') as any;
    expect(goal.progress).toBe(50);
    expect(goal.milestones.find((m: any) => m.title === 'Outline').done).toBe(true);

    const missing = await executeProposedAction(uid, action('update_goal', { goalTitle: 'No such goal', progress: 50 }));
    expect(missing).toMatch(/No matching goal/i);

    const reportMsg = await executeProposedAction(uid, action('generate_report', { kind: 'weekly_review', periodStart: '2026-12-14', periodEnd: '2026-12-20' }));
    expect(reportMsg).toContain('Report');
    const report = (await db.reports.where('ownerId').equals(uid).toArray())[0];
    expect(report).toMatchObject({ kind: 'weekly_review', periodStart: '2026-12-14', periodEnd: '2026-12-20', generatedBy: 'deterministic', privacy: { aiAccessible: false, kbEligible: false, shareable: false, restricted: false } });
    expect(report.sources).toEqual(expect.any(Array));

    expect(await executeProposedAction(uid, action('search_records', { query: 'launch' }))).toBe('Searching for “launch”.');
    expect(await executeProposedAction(uid, action('search_records', {}))).toBe('No search query was provided.');
    expect(await executeProposedAction(uid, { ...action('create_task', { title: '' }), type: 'unknown_type' as any } as any)).toMatch(/not supported/i);
  });

  it('persists action confirmation state only for the owning account', async () => {
    const uid = owner();
    const other = owner();
    const now = nowIso();
    const base = {
      createdAt: now, updatedAt: now, deletedAt: null, serverVersion: 0, conversationId: 'conv_1', role: 'assistant',
      content: 'Proposed', sources: [], actions: [action('create_task', { title: 'A' }, 'act_a'), action('create_task', { title: 'B' }, 'act_b')],
    };
    await db.ai_messages.put({ ...base, id: 'msg_own', ownerId: uid } as any);
    await db.ai_messages.put({ ...base, id: 'msg_other', ownerId: other } as any);

    await updateMessageActionState(other, 'msg_own', 'act_a', { status: 'confirmed', result: 'Wrong owner' });
    expect((await db.ai_messages.get('msg_own') as any).actions[0].status).toBeUndefined();

    await updateMessageActionState(uid, 'msg_own', 'act_a', { status: 'confirmed', result: 'Task created' });
    let stored = await db.ai_messages.get('msg_own') as any;
    expect(stored.actions[0]).toMatchObject({ id: 'act_a', status: 'confirmed', result: 'Task created' });
    expect(stored.actions[1].status).toBeUndefined();

    await updateMessageActionState(uid, 'msg_own', 'act_b', { status: 'dismissed', result: 'Dismissed — no changes were made.' });
    stored = await db.ai_messages.get('msg_own') as any;
    expect(stored.actions[1]).toMatchObject({ status: 'dismissed', result: 'Dismissed — no changes were made.' });

    await updateMessageActionState(uid, 'msg_own', 'act_missing', { status: 'confirmed' });
    expect((await db.ai_messages.get('msg_own') as any).actions).toHaveLength(2);
    await updateMessageActionState(uid, 'msg_missing', 'act_a', { status: 'confirmed' });
    expect(await db.ai_messages.get('msg_missing')).toBeUndefined();
  });
});
