import type { DiaryBlock, DiaryTemplate, DiaryTemplateContent } from '@ded/shared';
import { saveRecord } from '../lib/records';
import { db, type StoredTemplate } from '../lib/db';
import { newId } from '../lib/ids';

interface BuiltinTemplateDef {
  slug: string;
  name: string;
  description: string;
  content: DiaryTemplateContent;
}

function checklist(items: string[]): DiaryBlock {
  return { id: newId('blk'), type: 'checklist', items: items.map((text) => ({ id: newId('itm'), text, done: false })) };
}
function promptBlock(text: string, level: 1 | 2 | 3 = 2): DiaryBlock {
  return { id: newId('blk'), type: 'heading', text, level };
}

export const BUILTIN_TEMPLATES: BuiltinTemplateDef[] = [
  {
    slug: 'morning_pages',
    name: 'Morning Pages',
    description: 'Clear the mind before the day begins: intention, free writing and three priorities.',
    content: {
      dailyTitle: 'Morning Pages',
      intention: 'Today I intend to…',
      journalHtml: '<p>What is on my mind this morning?</p><p><br></p>',
      gaps: [
        { title: 'First priority', placeholder: 'The one thing that matters most today' },
        { title: 'Something I am looking forward to', placeholder: '…' },
      ],
      blocks: [checklist(['Three priorities identified', 'Calendar reviewed for surprises', 'One bold decision made'])],
    },
  },
  {
    slug: 'daily_standup',
    name: 'Daily Standup',
    description: 'A structured personal standup: progress, priorities and blockers.',
    content: {
      dailyTitle: 'Daily Standup',
      intention: 'What will make today a success?',
      journalHtml: '<h2>Yesterday</h2><p>What did I complete?</p><h2>Today</h2><p>What will I move forward?</p><h2>Blockers</h2><p>What is in the way, and what is my next move?</p>',
      gaps: [{ title: 'Top outcome', placeholder: 'Define done for today' }],
      blocks: [checklist(['Top priority identified', 'Blockers surfaced', 'One person to contact'])],
    },
  },
  {
    slug: 'evening_reflection',
    name: 'Evening Reflection',
    description: 'Close the day deliberately: wins, lessons and what is outstanding.',
    content: {
      dailyTitle: 'Evening Reflection',
      intention: 'What did today teach me?',
      journalHtml: '<h2>How the day went</h2><p></p><h2>What I would do differently</h2><p></p>',
      gaps: [
        { title: 'One win', placeholder: 'However small' },
        { title: 'One lesson', placeholder: 'What will I carry forward?' },
      ],
      blocks: [checklist(['Day reviewed', 'Tomorrow planned', 'Open loops captured'])],
    },
  },
  {
    slug: 'gratitude',
    name: 'Gratitude Journal',
    description: 'Three good things and why they mattered.',
    content: {
      dailyTitle: 'Gratitude',
      intention: 'What am I thankful for today?',
      journalHtml: '<p>Three things I am grateful for today:</p><ol><li></li><li></li><li></li></ol><p>Why they mattered:</p><p></p>',
      gaps: [{ title: 'People who made a difference', placeholder: 'Names and why' }],
    },
  },
  {
    slug: 'meeting_notes',
    name: 'Meeting Notes',
    description: 'Capture decisions, commitments and follow-ups from a meeting.',
    content: {
      dailyTitle: 'Meeting Notes',
      journalHtml: '<h2>Attendees</h2><p></p><h2>Decisions</h2><p></p><h2>Discussion</h2><p></p><h2>Follow-ups</h2><p></p>',
      gaps: [{ title: 'Meeting purpose', placeholder: 'What are we deciding?' }],
      blocks: [checklist(['Decisions recorded', 'Commitments captured', 'Follow-up date set'])],
    },
  },
  {
    slug: 'project_planner',
    name: 'Project Planner',
    description: 'Plan a project: objective, milestones, risks and next actions.',
    content: {
      dailyTitle: 'Project Planner',
      intention: 'What outcome defines success?',
      journalHtml: '<h2>Objective</h2><p></p><h2>Scope</h2><p></p><h2>Risks</h2><p></p><h2>Next actions</h2><p></p>',
      gaps: [{ title: 'Definition of done', placeholder: 'How will we know it is complete?' }],
      blocks: [checklist(['Milestones defined', 'Owner assigned', 'First next action scheduled'])],
    },
  },
  {
    slug: 'weekly_review',
    name: 'Weekly Review',
    description: 'Review commitments, priorities, wins and the week ahead.',
    content: {
      dailyTitle: 'Weekly Review',
      intention: 'What is the one theme for next week?',
      journalHtml: '<h2>Wins</h2><p></p><h2>Open loops</h2><p></p><h2>Lessons</h2><p></p><h2>Priorities for next week</h2><p></p>',
      gaps: [
        { title: 'Top three priorities', placeholder: 'What must move next week?' },
        { title: 'One thing to stop doing', placeholder: '…' },
      ],
      blocks: [checklist(['Inbox processed', 'Calendar reviewed', 'Commitments checked', 'Goals updated'])],
    },
  },
  {
    slug: 'monthly_review',
    name: 'Monthly Review',
    description: 'Step back: the month in review, progress against goals and next month’s intent.',
    content: {
      dailyTitle: 'Monthly Review',
      intention: 'What is the theme of the coming month?',
      journalHtml: '<h2>Month in review</h2><p></p><h2>Progress against goals</h2><p></p><h2>Energy and focus</h2><p></p><h2>Intention for next month</h2><p></p>',
      gaps: [{ title: 'Biggest lesson', placeholder: '…' }],
      blocks: [checklist(['Goals reviewed', 'Reports generated', 'Next month priorities set'])],
    },
  },
  {
    slug: 'travel_log',
    name: 'Travel Log',
    description: 'Record places, people, impressions and details worth remembering.',
    content: {
      dailyTitle: 'Travel Log',
      journalHtml: '<h2>Where and with whom</h2><p></p><h2>Impressions</h2><p></p><h2>Details worth remembering</h2><p></p>',
      gaps: [
        { title: 'Place', placeholder: 'City, venue, address…' },
        { title: 'People met', placeholder: '…' },
      ],
      blocks: [{ id: newId('blk'), type: 'image', caption: 'A photo from today' }],
    },
  },
  {
    slug: 'idea_capture',
    name: 'Idea Capture',
    description: 'Capture an idea quickly, then pressure-test it.',
    content: {
      dailyTitle: 'Idea Capture',
      intention: 'What idea is worth exploring?',
      journalHtml: '<h2>The idea</h2><p></p><h2>Why it matters</h2><p></p><h2>First experiment</h2><p></p>',
      gaps: [{ title: 'Next smallest step', placeholder: 'A one-hour action' }],
    },
  },
  {
    slug: 'executive_briefing',
    name: 'Executive Briefing',
    description: 'A concise executive-style page: situation, key decisions, people and follow-ups.',
    content: {
      dailyTitle: 'Executive Briefing',
      intention: 'The single most important outcome today is…',
      journalHtml: '<h2>Situation</h2><p></p><h2>Key decisions</h2><p></p><h2>People and stakeholder notes</h2><p></p><h2>Risks and watch items</h2><p></p>',
      gaps: [
        { title: 'Decision needed', placeholder: 'What needs a decision, and from whom?' },
        { title: 'Commitment to keep', placeholder: '…' },
      ],
      blocks: [checklist(['Top decision made', 'Key commitment captured', 'Follow-up scheduled'])],
    },
  },
];

export function builtinTemplateId(ownerId: string, slug: string): string {
  return `tpl_${ownerId}_${slug}`;
}

export async function ensureBuiltinTemplates(ownerId: string): Promise<void> {
  const existing = await db.templates.where('ownerId').equals(ownerId).toArray();
  const existingIds = new Set(existing.map((t) => t.id));
  const now = new Date().toISOString();
  for (const def of BUILTIN_TEMPLATES) {
    const id = builtinTemplateId(ownerId, def.slug);
    if (existingIds.has(id)) continue;
    const row: DiaryTemplate = {
      id, createdAt: now, updatedAt: now, deletedAt: null,
      name: def.name, description: def.description, builtin: true,
      content: { ...def.content, blocks: def.content.blocks ? def.content.blocks.map((b) => ({ ...b, items: b.items?.map((it) => ({ ...it, id: newId('itm') })) })) : undefined },
    };
    await saveRecord('templates', row as any, ownerId, { queue: false, silent: true });
  }
}

export function templatePreview(t: StoredTemplate): string {
  return (t.description || '').slice(0, 140);
}
