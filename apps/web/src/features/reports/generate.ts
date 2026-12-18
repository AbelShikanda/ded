import type { SourceRef } from '@ded/shared';
import type { StoredCommitment, StoredDiaryDate, StoredEntry, StoredGoal, StoredKnowledgeItem, StoredReport, StoredTask } from '../../lib/db';
import { eachDay, formatLongDate, formatMediumDate, formatShortDate } from '../../lib/dates';
import { stripHtml, truncate } from '../../lib/ids';

export type ReportKind = 'weekly_review' | 'monthly_review' | 'goal_progress' | 'commitments' | 'diary_digest' | 'custom';

export const REPORT_KINDS: { id: ReportKind; label: string; description: string }[] = [
  { id: 'weekly_review', label: 'Weekly Review', description: 'Wins, priorities, commitments and lessons for the week.' },
  { id: 'monthly_review', label: 'Monthly Review', description: 'Progress, themes and goal movement across the month.' },
  { id: 'goal_progress', label: 'Goal Progress', description: 'Status, milestones and updates for goals active in the period.' },
  { id: 'commitments', label: 'Commitments & Follow-ups', description: 'Who owes what, what is due and what was fulfilled.' },
  { id: 'diary_digest', label: 'Diary Digest', description: 'A narrative digest of diary pages and entries in the period.' },
  { id: 'custom', label: 'Custom Report', description: 'A combined report over any date range.' },
];

export interface ReportData {
  diary_dates: StoredDiaryDate[];
  entries: StoredEntry[];
  tasks: StoredTask[];
  commitments: StoredCommitment[];
  goals: StoredGoal[];
  knowledge_items: StoredKnowledgeItem[];
}

export interface GeneratedReport {
  title: string;
  kind: ReportKind;
  periodStart: string;
  periodEnd: string;
  contentMarkdown: string;
  sources: SourceRef[];
}

function inRange(date: string | null | undefined, start: string, end: string): boolean {
  if (!date) return false;
  return date >= start && date <= end;
}
function bullet(lines: string[]): string { return lines.map((l) => `- ${l}`).join('\n'); }
function clean(s: string, max = 300): string { return truncate((s || '').replace(/\s+/g, ' ').trim(), max); }

export function generateReportContent(kind: ReportKind, start: string, end: string, data: ReportData, opts: { title?: string; focusGoalId?: string } = {}): GeneratedReport {
  const diaries = data.diary_dates.filter((d) => inRange(d.date, start, end)).sort((a, b) => a.date.localeCompare(b.date));
  const entries = data.entries.filter((e) => !e.archived && inRange(e.date, start, end)).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
  const tasks = data.tasks;
  const tasksCompleted = tasks.filter((t) => inRange(t.completedAt ? t.completedAt.slice(0, 10) : null, start, end) && t.status === 'completed');
  const tasksDue = tasks.filter((t) => inRange(t.dueDate, start, end));
  const tasksOpen = tasksDue.filter((t) => t.status !== 'completed' && t.status !== 'cancelled');
  const commitments = data.commitments;
  const commitmentsUpdated = commitments.filter((c) => inRange((c.expectedDate ?? c.followUpDate ?? c.updatedAt?.slice(0, 10)) ?? null, start, end) || (c.status === 'fulfilled' && inRange(c.updatedAt?.slice(0, 10), start, end)) || inRange((c.createdAt ?? '').slice(0, 10), start, end));
  const goals = data.goals.filter((g) => {
    if (opts.focusGoalId) return g.id === opts.focusGoalId;
    if (g.status === 'active') return true;
    if (inRange((g.updatedAt ?? '').slice(0, 10), start, end)) return true;
    if (inRange(g.startDate, start, end) || inRange(g.targetDate, start, end)) return true;
    return (g.updates ?? []).some((u) => inRange(u.at.slice(0, 10), start, end));
  });
  const knowledgeApproved = data.knowledge_items.filter((k) => k.status === 'approved' && inRange((k.updatedAt ?? '').slice(0, 10), start, end));

  const sources: SourceRef[] = [];
  const addSource = (s: SourceRef) => { if (!sources.some((x) => x.id === s.id && x.kind === s.kind)) sources.push(s); };
  for (const d of diaries) addSource({ id: d.id, kind: 'diary_date', title: d.title || `Diary ${d.date}`, date: d.date });
  for (const e of entries) addSource({ id: e.id, kind: 'entry', title: e.title || 'Untitled entry', date: e.date, snippet: clean(e.contentText, 120) });
  for (const t of tasksCompleted) addSource({ id: t.id, kind: 'task', title: t.title, date: t.dueDate });
  for (const c of commitmentsUpdated) addSource({ id: c.id, kind: 'commitment', title: `${c.person || c.organization || ''} — ${c.description}`.trim(), date: c.expectedDate });
  for (const g of goals) addSource({ id: g.id, kind: 'goal', title: g.title, date: g.targetDate });
  for (const k of knowledgeApproved) addSource({ id: k.id, kind: 'knowledge_item', title: k.title });

  const kindLabel = REPORT_KINDS.find((k) => k.id === kind)?.label ?? 'Report';
  const title = opts.title?.trim() || `${kindLabel}: ${formatShortDate(start)} – ${formatShortDate(end)}`;
  const lines: string[] = [];
  lines.push(`# ${title}`, '');
  lines.push(`**Period:** ${formatLongDate(start)} – ${formatLongDate(end)}  `);
  lines.push(`**Generated:** ${formatLongDate(new Date().toISOString().slice(0, 10))} (deterministic summary — no AI provider used)`, '');
  lines.push('---', '');

  const includeDiary = kind === 'weekly_review' || kind === 'monthly_review' || kind === 'diary_digest' || kind === 'custom';
  const includeGoals = kind !== 'commitments' && kind !== 'diary_digest';
  const includeCommitments = kind !== 'goal_progress' && kind !== 'diary_digest';

  if (kind === 'weekly_review') {
    lines.push('## Snapshot', '');
    lines.push(bullet([
      `Diary pages written: **${diaries.length}** of ${eachDay(start, end).length} days`,
      `Entries captured: **${entries.length}**`,
      `Tasks completed: **${tasksCompleted.length}**`,
      `Tasks still open in period: **${tasksOpen.length}**`,
      `Commitments needing attention: **${commitments.filter((c) => c.status === 'open').length}**`,
      `Active goals: **${goals.filter((g) => g.status === 'active').length}**`,
    ]), '');
  }

  if (includeDiary) {
    lines.push('## Diary pages', '');
    if (!diaries.length) lines.push('_No diary pages in this period._', '');
    for (const d of diaries) {
      lines.push(`### ${formatLongDate(d.date)} — ${d.title || 'Untitled'}`, '');
      if (d.intention) lines.push(`**Intention:** ${clean(d.intention, 240)}`, '');
      if (d.highlights) lines.push(`**Highlights:** ${clean(d.highlights, 320)}`, '');
      if (d.accomplishments) lines.push(`**Accomplishments:** ${clean(d.accomplishments, 320)}`, '');
      if (d.lessons) lines.push(`**Lessons:** ${clean(d.lessons, 320)}`, '');
      if (d.outstanding) lines.push(`**Outstanding:** ${clean(d.outstanding, 320)}`, '');
      if (d.eveningReflection) lines.push(`**Evening reflection:** ${clean(d.eveningReflection, 360)}`, '');
      if (d.mood !== null && d.mood !== undefined) lines.push(`**Mood:** ${d.mood}/10 · **Day rating:** ${d.rating ?? '—'}/10`, '');
      const journal = stripHtml(d.journalHtml || '');
      if (journal && kind !== 'weekly_review') lines.push(clean(journal, 600), '');
      lines.push('');
    }
  }

  if (kind === 'weekly_review' || kind === 'monthly_review' || kind === 'custom' || kind === 'diary_digest') {
    lines.push('## Entries', '');
    if (!entries.length) lines.push('_No entries in this period._', '');
    else {
      const tagCount = new Map<string, number>();
      for (const e of entries) for (const tag of e.tags ?? []) tagCount.set(tag, (tagCount.get(tag) ?? 0) + 1);
      const topTags = [...tagCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
      if (topTags.length) lines.push(`**Themes:** ${topTags.map(([t, n]) => `#${t} (${n})`).join(', ')}`, '');
      for (const e of entries) {
        lines.push(`### ${e.title || 'Untitled entry'}${e.date ? ` — ${formatMediumDate(e.date)}` : ''}`, '');
        lines.push(clean(e.contentText, 500) || '_Empty entry_', '');
        if (e.tags?.length) lines.push(`_Tags: ${e.tags.join(', ')}_`, '');
        lines.push('');
      }
    }
  }

  if (kind !== 'diary_digest') {
    lines.push('## Tasks & progress', '');
    lines.push(`**Completed (${tasksCompleted.length})**`, '');
    if (tasksCompleted.length) lines.push(bullet(tasksCompleted.map((t) => `${t.title}${t.goalId ? ' _(linked to goal)_' : ''}`)), '');
    else lines.push('_Nothing marked complete in this period._', '');
    lines.push(`**Open / carried (${tasksOpen.length})**`, '');
    if (tasksOpen.length) lines.push(bullet(tasksOpen.map((t) => `${t.title} — ${t.status.replace('_', ' ')}${t.dueDate ? `, due ${formatShortDate(t.dueDate)}` : ''}${t.priority === 'urgent' || t.priority === 'high' ? ` [${t.priority}]` : ''}`)), '');
    else lines.push('_No open tasks due in this period._', '');
    lines.push('');
  }

  if (includeGoals) {
    lines.push('## Goal progress', '');
    if (!goals.length) lines.push('_No goals active or updated in this period._', '');
    for (const g of goals) {
      lines.push(`### ${g.title}`, '');
      lines.push(`**Status:** ${g.status} · **Progress:** ${Math.round(g.progress)}%${g.targetDate ? ` · **Target:** ${formatMediumDate(g.targetDate)}` : ''}`, '');
      if (g.description) lines.push(clean(g.description, 400), '');
      const done = (g.milestones ?? []).filter((m) => m.done).length;
      if ((g.milestones ?? []).length) lines.push(`**Milestones:** ${done} of ${g.milestones.length} complete — ${g.milestones.map((m) => `${m.done ? '✓' : '○'} ${m.title}`).join(', ')}`, '');
      const updates = (g.updates ?? []).filter((u) => inRange(u.at.slice(0, 10), start, end));
      if (updates.length) lines.push(`**Updates:** ${updates.map((u) => `${formatMediumDate(u.at.slice(0, 10))}: ${clean(u.text, 180)}${u.progress != null ? ` (${Math.round(u.progress)}%)` : ''}`).join('; ')}`, '');
      lines.push('');
    }
    if (!lines[lines.length - 1]?.startsWith('##')) lines.push('');
  }

  if (includeCommitments) {
    lines.push('## Commitments & follow-ups', '');
    const open = commitments.filter((c) => c.status === 'open');
    const fulfilled = commitmentsUpdated.filter((c) => c.status === 'fulfilled');
    const cancelled = commitmentsUpdated.filter((c) => c.status === 'cancelled');
    lines.push(`**Open (${open.length})**`, '');
    if (open.length) lines.push(bullet(open.map((c) => `${c.madeBy === 'me' ? 'I owe' : `${c.person || 'They'} owes`} **${c.person || c.organization || '—'}**: ${clean(c.description, 160)}${c.expectedDate ? ` — expected ${formatShortDate(c.expectedDate)}` : ''}${c.followUpDate ? ` — follow up ${formatShortDate(c.followUpDate)}` : ''}`)), '');
    else lines.push('_No open commitments._', '');
    if (fulfilled.length) { lines.push('', `**Fulfilled in period (${fulfilled.length})**`, '', bullet(fulfilled.map((c) => `${c.person || c.organization || '—'}: ${clean(c.description, 160)}`)), ''); }
    if (cancelled.length) { lines.push(`**Cancelled in period (${cancelled.length})**`, '', bullet(cancelled.map((c) => `${c.person || c.organization || '—'}: ${clean(c.description, 160)}`)), ''); }
    lines.push('');
  }

  if (kind === 'weekly_review' || kind === 'monthly_review') {
    lines.push('## Looking ahead', '');
    const upcoming = tasksOpen
      .filter((t) => t.dueDate && t.dueDate >= new Date().toISOString().slice(0, 10))
      .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? '')).slice(0, 10);
    lines.push(upcoming.length ? bullet(upcoming.map((t) => `${t.title}${t.dueDate ? ` — due ${formatMediumDate(t.dueDate)}` : ''}`)) : '_No upcoming tasks scheduled._', '');
    const activeGoals = data.goals.filter((g) => g.status === 'active');
    if (activeGoals.length) lines.push('', bullet(activeGoals.map((g) => `Continue **${g.title}** (${Math.round(g.progress)}%)`)), '');
    lines.push('');
  }

  if (kind === 'monthly_review') {
    const moodValues = diaries.map((d) => d.mood).filter((m): m is number => typeof m === 'number');
    if (moodValues.length || knowledgeApproved.length) {
      lines.push('## Signals', '');
      if (moodValues.length) lines.push(`- Average mood: **${(moodValues.reduce((a, b) => a + b, 0) / moodValues.length).toFixed(1)}/10** across ${moodValues.length} check-ins`, '');
      if (knowledgeApproved.length) lines.push(`- Knowledgebase additions approved: **${knowledgeApproved.length}** (${knowledgeApproved.slice(0, 5).map((k) => k.title).join(', ')}${knowledgeApproved.length > 5 ? '…' : ''})`, '');
      lines.push('');
    }
  }

  if (kind === 'custom') {
    lines.push('## Knowledgebase items updated', '');
    lines.push(knowledgeApproved.length ? bullet(knowledgeApproved.map((k) => `${k.title} (${k.type.replace('_', ' ')})`)) : '_None approved in this period._', '');
    lines.push('');
  }

  lines.push('---', '', `_Sources consulted: ${sources.length} record${sources.length === 1 ? '' : 's'}. This report was assembled deterministically from your own records on this device._`);

  return { title, kind, periodStart: start, periodEnd: end, contentMarkdown: lines.join('\n'), sources };
}
