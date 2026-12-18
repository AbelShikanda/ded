import type { ProposedAction } from '@ded/shared';
import { saveEntry } from '../diary/model';
import { saveRecord } from '../../lib/records';
import { newId } from '../../lib/ids';
import { nowIso, db } from '../../lib/db';
import { isValidDateStr, todayStr, addDays } from '../../lib/dates';
import { generateReportContent, type ReportData, type ReportKind } from '../reports/generate';
import type { StoredAIMessage, StoredCommitment, StoredDiaryDate, StoredEntry, StoredGoal, StoredKnowledgeItem, StoredTask } from '../../lib/db';

function str(v: unknown, fallback = ''): string { return typeof v === 'string' ? v.trim() : fallback; }
function isDate(v: unknown): v is string { return typeof v === 'string' && isValidDateStr(v); }
function escapeHtml(s: string): string { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function textToHtml(text: string): string {
  return text.split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('');
}

async function loadReportData(ownerId: string): Promise<ReportData> {
  const load = async <T,>(entity: string): Promise<T[]> => (await db.table(entity).where('ownerId').equals(ownerId).toArray()).filter((r: any) => !r.deletedAt) as T[];
  const [diary_dates, entries, tasks, commitments, goals, knowledge_items] = await Promise.all([
    load<StoredDiaryDate>('diary_dates'), load<StoredEntry>('entries'), load<StoredTask>('tasks'),
    load<StoredCommitment>('commitments'), load<StoredGoal>('goals'), load<StoredKnowledgeItem>('knowledge_items'),
  ]);
  return { diary_dates, entries, tasks, commitments, goals, knowledge_items };
}

/** Execute a user-confirmed AI-proposed action against local-first records. Never called without confirmation. */
export async function executeProposedAction(ownerId: string, action: ProposedAction): Promise<string> {
  const p = (action.params ?? {}) as Record<string, any>;
  const now = nowIso();
  switch (action.type) {
    case 'create_entry': {
      const date = isDate(p.date) ? p.date : null;
      const content = str(p.content) || str(p.text) || str(p.body);
      const title = str(p.title) || (date ? 'Untitled entry' : 'Quick capture');
      const entry = await saveEntry(ownerId, {
        date, title, contentText: content, contentHtml: textToHtml(content), mode: 'rich',
        tags: Array.isArray(p.tags) ? p.tags.map((t: any) => String(t)).filter(Boolean) : [],
        categories: Array.isArray(p.categories) ? p.categories.map((t: any) => String(t)).filter(Boolean) : [],
        status: 'draft',
      });
      return `Entry “${entry.title}” created${date ? ` on ${date}` : ' in the Inbox'}.`;
    }
    case 'create_task': {
      const title = str(p.title) || action.summary || 'New task';
      const dueDate = isDate(p.dueDate) ? p.dueDate : null;
      const priority = ['low', 'medium', 'high', 'urgent'].includes(p.priority) ? p.priority : 'medium';
      let goalId = str(p.goalId) || null;
      if (goalId) {
        const goal = await db.goals.get(goalId) as StoredGoal | undefined;
        if (!goal || goal.ownerId !== ownerId || goal.deletedAt) goalId = null;
      }
      const task = {
        id: newId('tsk'), createdAt: now, updatedAt: now, deletedAt: null,
        title, description: str(p.description), dueDate, dueTime: /^\d{2}:\d{2}$/.test(str(p.dueTime)) ? str(p.dueTime) : null,
        priority, status: 'not_started', category: str(p.category, 'General'), tags: Array.isArray(p.tags) ? p.tags.map(String) : [],
        subtasks: [], attachments: [], entryId: null, goalId, recurrence: null, completedAt: null,
        history: [{ at: now, action: 'created', detail: 'Created from a confirmed assistant suggestion' }],
      };
      await saveRecord('tasks', task as any, ownerId);
      return `Task “${title}” created${dueDate ? `, due ${dueDate}` : ''}.`;
    }
    case 'create_reminder': {
      const title = str(p.title) || action.summary || 'Reminder';
      let remindAt = typeof p.remindAt === 'string' ? p.remindAt : '';
      if (!remindAt || Number.isNaN(new Date(remindAt).getTime())) {
        const d = isDate(p.date) ? p.date : addDays(todayStr(), 1);
        const time = /^\d{2}:\d{2}$/.test(str(p.time)) ? str(p.time) : '09:00';
        remindAt = new Date(`${d}T${time}:00`).toISOString();
      }
      const reminder = {
        id: newId('rem'), createdAt: now, updatedAt: now, deletedAt: null,
        title, note: str(p.note) || str(p.description), remindAt, recurrence: null,
        category: ['diary', 'planning', 'reflection', 'weekly_review', 'monthly_review', 'task', 'commitment', 'goal', 'custom'].includes(p.category) ? p.category : 'custom',
        linkedId: null, enabled: true, lastFiredAt: null,
      };
      await saveRecord('reminders', reminder as any, ownerId);
      return `Reminder “${title}” set for ${new Date(remindAt).toLocaleString()}.`;
    }
    case 'create_commitment': {
      const description = str(p.description) || action.summary || 'Commitment';
      const person = str(p.person);
      const commitment = {
        id: newId('cmt'), createdAt: now, updatedAt: now, deletedAt: null,
        description, person, organization: str(p.organization),
        madeBy: p.madeBy === 'them' ? 'them' : 'me',
        expectedDate: isDate(p.expectedDate) ? p.expectedDate : null, status: 'open',
        followUpDate: isDate(p.followUpDate) ? p.followUpDate : null,
        notes: str(p.notes), entryIds: [], taskIds: [],
        history: [{ at: now, action: 'created', detail: 'Created from a confirmed assistant suggestion' }],
      };
      await saveRecord('commitments', commitment as any, ownerId);
      return `Commitment${person ? ` with ${person}` : ''} recorded.`;
    }
    case 'update_goal': {
      const goal = p.goalId ? (await db.goals.get(String(p.goalId))) as StoredGoal | undefined : undefined;
      if (!goal || goal.ownerId !== ownerId || goal.deletedAt) {
        const goals = (await db.goals.where('ownerId').equals(ownerId).toArray()).filter((g) => !g.deletedAt);
        const match = p.goalTitle ? goals.find((g) => g.title.toLowerCase().includes(String(p.goalTitle).toLowerCase())) : undefined;
        if (!match) return 'No matching goal was found; nothing was changed.';
        return applyGoalUpdate(match, p, ownerId, now);
      }
      return applyGoalUpdate(goal, p, ownerId, now);
    }
    case 'generate_report': {
      const kind = (['weekly_review', 'monthly_review', 'goal_progress', 'commitments', 'diary_digest', 'custom'].includes(p.kind) ? p.kind : 'weekly_review') as ReportKind;
      const end = isDate(p.periodEnd) ? p.periodEnd : todayStr();
      const start = isDate(p.periodStart) ? p.periodStart : addDays(end, -6);
      const data = await loadReportData(ownerId);
      const generated = generateReportContent(kind, start, end, data, { title: str(p.title) || undefined });
      const report = {
        id: newId('rep'), createdAt: now, updatedAt: now, deletedAt: null,
        title: generated.title, kind, periodStart: start, periodEnd: end, contentMarkdown: generated.contentMarkdown,
        sources: generated.sources, generatedBy: 'deterministic', privacy: { aiAccessible: false, kbEligible: false, shareable: false, restricted: false },
      };
      await saveRecord('reports', report as any, ownerId);
      return `Report “${generated.title}” generated. Open Reports to review or share it.`;
    }
    case 'search_records': {
      const q = str(p.query) || str(p.q);
      if (q && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('ded:search', { detail: { q } }));
      return q ? `Searching for “${q}”.` : 'No search query was provided.';
    }
    default:
      return 'This action type is not supported on this device.';
  }
}

async function applyGoalUpdate(goal: StoredGoal, p: Record<string, any>, ownerId: string, now: string): Promise<string> {
  const next: any = { ...goal };
  let changed = false;
  const updateText = str(p.update) || str(p.note);
  if (typeof p.progress === 'number' && Number.isFinite(p.progress)) {
    next.progress = Math.max(0, Math.min(100, Math.round(p.progress)));
    changed = true;
  }
  if (p.status && ['active', 'paused', 'completed', 'abandoned'].includes(p.status)) { next.status = p.status; changed = true; }
  if (Array.isArray(next.milestones)) {
    const ms = next.milestones.map((m: any) => ({ ...m }));
    if (typeof p.milestoneId === 'string') {
      const idx = ms.findIndex((m: any) => m.id === p.milestoneId);
      if (idx >= 0 && typeof p.milestoneDone === 'boolean') { ms[idx].done = p.milestoneDone; changed = true; }
    } else if (typeof p.milestoneTitle === 'string') {
      const idx = ms.findIndex((m: any) => m.title.toLowerCase() === String(p.milestoneTitle).toLowerCase());
      if (idx >= 0) { ms[idx].done = p.milestoneDone !== false; changed = true; }
      else { ms.push({ id: newId('ms'), title: String(p.milestoneTitle), done: p.milestoneDone !== false, dueDate: null }); changed = true; }
    }
    if (changed) next.milestones = ms;
    if (ms.length && typeof p.milestoneDone === 'boolean') {
      const auto = Math.round((ms.filter((m: any) => m.done).length / ms.length) * 100);
      if (typeof p.progress !== 'number' && p.status === undefined) next.progress = auto;
    }
  }
  if (updateText || changed) {
    const updates = Array.isArray(next.updates) ? [...next.updates] : [];
    if (updateText) updates.push({ at: now, text: updateText, progress: next.progress ?? goal.progress });
    next.updates = updates;
    await saveRecord('goals', next, ownerId);
    return `Goal “${goal.title}” updated${updateText ? ': ' + updateText.slice(0, 80) : ''}.`;
  }
  return 'No supported goal changes were included in this action.';
}

export interface ActionStatePatch {
  status: NonNullable<ProposedAction['status']>;
  result?: string;
}

export async function updateMessageActionState(ownerId: string, messageId: string, actionId: string, patch: ActionStatePatch): Promise<void> {
  const message = await db.ai_messages.get(messageId) as StoredAIMessage | undefined;
  if (!message || message.ownerId !== ownerId || message.deletedAt) return;
  if (!(message.actions ?? []).some((a) => a.id === actionId)) return;
  const actions = (message.actions ?? []).map((a) => (a.id === actionId ? { ...a, ...patch } : a));
  await saveRecord('ai_messages', { id: message.id, actions } as any, ownerId);
}
