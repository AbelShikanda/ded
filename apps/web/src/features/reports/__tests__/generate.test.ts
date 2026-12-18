import { describe, expect, it } from 'vitest';
import { generateReportContent, type ReportData } from '../generate';

function fixture(): ReportData {
  return {
    diary_dates: [
      { id: 'dd1', date: '2026-12-16', title: 'Deep work day', intention: 'Finish the launch brief', highlights: 'Shipped beta', mood: 8, rating: 8, journalHtml: '<p>Solid day</p>' },
      { id: 'dd2', date: '2026-11-30', title: 'Outside range' },
    ] as any,
    entries: [
      { id: 'en1', date: '2026-12-17', title: 'Launch note', contentText: 'Prepared release checklist', tags: ['launch', 'focus'], archived: false },
      { id: 'en2', date: '2026-12-17', title: 'Archived', contentText: 'hidden', tags: ['x'], archived: true },
      { id: 'en3', date: '2026-12-18', title: 'Second note', contentText: 'Followed up with team', tags: ['launch'], archived: false },
    ] as any,
    tasks: [
      { id: 't1', title: 'Write brief', status: 'completed', dueDate: '2026-12-16', completedAt: '2026-12-16T10:00:00.000Z' },
      { id: 't2', title: 'Call client', status: 'todo', dueDate: '2026-12-18' },
      { id: 't3', title: 'Old open task', status: 'todo', dueDate: '2026-11-01' },
    ] as any,
    commitments: [
      { id: 'c1', description: 'Send proposal', person: 'Maya', status: 'open', expectedDate: '2026-12-19', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-16T00:00:00.000Z' },
      { id: 'c2', description: 'Old closed', person: 'Sam', status: 'cancelled', expectedDate: '2026-10-01', createdAt: '2026-09-01T00:00:00.000Z', updatedAt: '2026-10-01T00:00:00.000Z' },
    ] as any,
    goals: [
      { id: 'g1', title: 'Launch product', status: 'active', startDate: '2026-12-01', targetDate: '2027-03-01', updatedAt: '2026-12-10T00:00:00.000Z', updates: [] },
      { id: 'g2', title: 'Past goal', status: 'completed', startDate: '2025-01-01', targetDate: '2025-03-01', updatedAt: '2025-03-01T00:00:00.000Z', updates: [] },
    ] as any,
    knowledge_items: [
      { id: 'k1', title: 'Playbook', status: 'approved', updatedAt: '2026-12-15T00:00:00.000Z' },
      { id: 'k2', title: 'Draft idea', status: 'pending', updatedAt: '2026-12-15T00:00:00.000Z' },
    ] as any,
  };
}

describe('generateReportContent', () => {
  const start = '2026-12-14';
  const end = '2026-12-20';

  it('generates a deterministic weekly review with in-range sources only', () => {
    const report = generateReportContent('weekly_review', start, end, fixture());
    expect(report.kind).toBe('weekly_review');
    expect(report.title).toBe('Weekly Review: 14/12/2026 – 20/12/2026');
    expect(report.contentMarkdown).toContain('## Snapshot');
    expect(report.contentMarkdown).toContain('Diary pages written: **1** of 7 days');
    expect(report.contentMarkdown).toContain('Entries captured: **2**');
    expect(report.contentMarkdown).toContain('Tasks completed: **1**');
    expect(report.contentMarkdown).toContain('Deep work day');
    expect(report.contentMarkdown).toContain('#launch (2)');
    expect(report.contentMarkdown).not.toContain('Outside range');
    expect(report.contentMarkdown).not.toContain('Archived');
    expect(report.contentMarkdown).not.toContain('Old open task');
    expect(report.contentMarkdown).toContain('no AI provider used');
    const ids = report.sources.map((s) => `${s.kind}:${s.id}`);
    expect(ids).toContain('diary_date:dd1');
    expect(ids).toContain('entry:en1');
    expect(ids).toContain('task:t1');
    expect(ids).toContain('commitment:c1');
    expect(ids).toContain('goal:g1');
    expect(ids).toContain('knowledge_item:k1');
    expect(ids).not.toContain('entry:en2');
    expect(ids).not.toContain('knowledge_item:k2');
  });

  it('supports focus goal and custom title', () => {
    const report = generateReportContent('goal_progress', start, end, fixture(), { title: 'Q4 Focus', focusGoalId: 'g2' });
    expect(report.title).toBe('Q4 Focus');
    expect(report.contentMarkdown).toContain('Past goal');
    expect(report.contentMarkdown).not.toContain('Launch product');
  });

  it('generates commitments report excluding goals section', () => {
    const report = generateReportContent('commitments', start, end, fixture());
    expect(report.contentMarkdown).toContain('Send proposal');
    expect(report.contentMarkdown).not.toContain('Old closed');
    expect(report.contentMarkdown).not.toContain('## Goals');
  });

  it('generates diary digest with entries and no commitments section', () => {
    const report = generateReportContent('diary_digest', start, end, fixture());
    expect(report.contentMarkdown).toContain('## Diary pages');
    expect(report.contentMarkdown).toContain('## Entries');
    expect(report.contentMarkdown).not.toContain('Commitments');
  });
});
