import { describe, expect, it } from 'vitest';
import { searchAll, type SearchSource } from '../search';

function fixture(): SearchSource {
  return {
    diary_dates: [
      {
        id: 'dd_1', date: '2026-12-18', title: 'Launch day reflection', intention: 'Keep the release calm',
        journalHtml: '<p>Shipped the launch</p>', journalText: 'Shipped the launch with the team', journalMode: 'rich', blocks: [
          { id: 'b1', type: 'checklist', items: [{ id: 'i1', text: 'Confirm pricing brief', done: true }] },
        ],
        highlights: 'Customer call went well', accomplishments: '', outstanding: '', lessons: '', mood: 8, rating: 9,
        eveningReflection: '', tags: ['milestone', 'launch'], privacy: {} as any,
      },
    ],
    entries: [
      { id: 'ent_1', date: '2026-12-18', time: '09:30', title: 'Board preparation', contentHtml: '<p>Reviewed the quarterly budget</p>', contentText: 'Reviewed the quarterly budget', mode: 'rich', blocks: [], categories: ['Work'], tags: ['finance'], people: ['Maya'], archived: false },
      {
        id: 'ent_blocks', date: null, time: null, title: 'Block only note', contentHtml: '', contentText: '', mode: 'blocks',
        blocks: [{ id: 'b2', type: 'text', text: 'A bright orange telescope idea' }, { id: 'b3', type: 'checklist', items: [{ id: 'i2', text: 'Email the observatory', done: false }] }],
        categories: [], tags: ['idea'], people: [], archived: false,
      },
      { id: 'ent_html', date: '2026-12-17', time: null, title: 'Legacy html note', contentHtml: '<p>History of the harbour</p>', contentText: '', mode: 'rich', blocks: [], categories: [], tags: [], people: [], archived: false },
    ],
    tasks: [
      { id: 'tsk_1', title: 'Send the proposal', description: 'Include the timeline', category: 'Work', tags: ['client'], dueDate: '2026-12-20', subtasks: [{ id: 's1', title: 'Draft budget', done: false }] },
    ],
    commitments: [
      { id: 'cmt_1', description: 'Follow up on the contract', person: 'Maya', organization: 'Northwind', notes: 'Legal review', expectedDate: '2026-12-22', followUpDate: null },
    ],
    goals: [
      { id: 'goal_1', title: 'Launch the product', description: 'Reach public beta', category: 'Work', targetDate: '2027-03-01', milestones: [{ id: 'm1', title: 'Finish onboarding', done: false }], updates: [{ at: '2026-12-01', text: 'Beta invites ready', progress: 50 }] },
    ],
    knowledge_items: [
      { id: 'kbi_1', title: 'Pricing playbook', content: 'Enterprise packaging guidance', category: 'Sales', tags: ['pricing'] },
    ],
    knowledge_documents: [
      { id: 'doc_1', title: 'Market research', filename: 'research.pdf', category: 'Strategy', tags: ['market'], extractedText: 'Customers value quick onboarding' },
    ],
    reports: [
      { id: 'rep_1', title: 'Weekly review', contentMarkdown: 'Deep work increased this week', kind: 'weekly_review', periodEnd: '2026-12-18' },
    ],
  } as any;
}

describe('searchAll', () => {
  it('returns nothing for an empty or whitespace-only query', () => {
    expect(searchAll('', fixture())).toEqual([]);
    expect(searchAll('   ', fixture())).toEqual([]);
  });

  it('searches every supported record type with type-specific routes', () => {
    const results = searchAll('a', fixture(), 50);
    const byType = new Map(results.map((r) => [r.type, r]));
    expect([...byType.keys()].sort()).toEqual(['commitment', 'diary', 'document', 'entry', 'goal', 'knowledge', 'report', 'task']);
    expect(byType.get('diary')).toMatchObject({ id: 'dd_1', route: '/diary/2026-12-18', date: '2026-12-18' });
    expect(byType.get('task')).toMatchObject({ id: 'tsk_1', route: '/tasks?task=tsk_1' });
    expect(byType.get('commitment')).toMatchObject({ id: 'cmt_1', route: '/commitments?commitment=cmt_1' });
    expect(byType.get('goal')).toMatchObject({ id: 'goal_1', route: '/goals?goal=goal_1' });
    expect(byType.get('knowledge')).toMatchObject({ id: 'kbi_1', route: '/knowledge?item=kbi_1' });
    expect(byType.get('document')).toMatchObject({ id: 'doc_1', route: '/knowledge?document=doc_1' });
    expect(byType.get('report')).toMatchObject({ id: 'rep_1', route: '/reports?report=rep_1' });
    expect(results.filter((r) => r.type === 'entry')).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'ent_1', route: '/diary/2026-12-18?entry=ent_1' }),
      expect.objectContaining({ id: 'ent_blocks', route: '/inbox?entry=ent_blocks' }),
    ]));
  });

  it('requires every query token and is case-insensitive', () => {
    expect(searchAll('QUARTERLY budget', fixture()).map((r) => r.id)).toEqual(['ent_1']);
    expect(searchAll('launch observatory', fixture()).map((r) => r.id)).toEqual([]);
  });

  it('indexes content that only exists inside blocks for diary pages and entries', () => {
    expect(searchAll('pricing brief', fixture())).toMatchObject([{ type: 'diary', id: 'dd_1' }]);
    expect(searchAll('orange telescope', fixture())).toMatchObject([{ type: 'entry', id: 'ent_blocks' }]);
    expect(searchAll('observatory', fixture())).toMatchObject([{ type: 'entry', id: 'ent_blocks' }]);
    expect(searchAll('milestone', fixture())).toMatchObject([{ type: 'diary', id: 'dd_1' }]);
    expect(searchAll('idea', fixture()).map((r) => r.id)).toContain('ent_blocks');
  });

  it('falls back to contentHtml when legacy diary pages or entries have no plain text field', () => {
    expect(searchAll('harbour', fixture())).toMatchObject([{ type: 'entry', id: 'ent_html' }]);
    const legacy = fixture();
    legacy.diary_dates[0].journalText = '';
    expect(searchAll('shipped launch', legacy)).toMatchObject([{ type: 'diary', id: 'dd_1' }]);
  });

  it('returns route for undated entries to the Inbox', () => {
    expect(searchAll('telescope', fixture())[0]).toMatchObject({ id: 'ent_blocks', date: null, route: '/inbox?entry=ent_blocks' });
  });

  it('ranks title matches above body-only matches and includes contextual snippets', () => {
    const results = searchAll('proposal', fixture());
    expect(results[0]).toMatchObject({ id: 'tsk_1', type: 'task' });
    const snippet = searchAll('timeline', fixture())[0].snippet;
    expect(snippet).toContain('timeline');
  });

  it('honors the result limit', () => {
    expect(searchAll('the', fixture(), 2)).toHaveLength(2);
  });
});
