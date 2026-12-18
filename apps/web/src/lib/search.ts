import type { AppNotification, StoredCommitment, StoredDiaryDate, StoredEntry, StoredGoal, StoredKnowledgeDocument, StoredKnowledgeItem, StoredReport, StoredTask } from './db';
import { stripHtml } from './ids';

export type SearchType = 'diary' | 'entry' | 'task' | 'commitment' | 'goal' | 'knowledge' | 'document' | 'report';

export interface SearchResult {
  id: string;
  type: SearchType;
  title: string;
  snippet: string;
  date: string | null;
  route: string;
  score: number;
}

export interface SearchSource {
  diary_dates: StoredDiaryDate[];
  entries: StoredEntry[];
  tasks: StoredTask[];
  commitments: StoredCommitment[];
  goals: StoredGoal[];
  knowledge_items: StoredKnowledgeItem[];
  knowledge_documents: StoredKnowledgeDocument[];
  reports: StoredReport[];
}

function blockText(blocks: StoredEntry['blocks'] | undefined): string {
  return (blocks ?? [])
    .flatMap((b) => [b.text, b.caption, b.attribution, b.url, ...(b.items ?? []).map((i) => i.text)])
    .filter(Boolean)
    .join(' ');
}
function tokenize(q: string): string[] {
  return q.toLowerCase().split(/\s+/).map((t) => t.trim()).filter((t) => t.length > 0);
}
function snippet(text: string, tokens: string[], radius = 70): string {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const idx = tokens.map((t) => clean.toLowerCase().indexOf(t)).filter((i) => i >= 0).sort((a, b) => a - b)[0];
  if (idx === undefined) return clean.slice(0, radius * 2);
  const start = Math.max(0, idx - radius);
  const end = Math.min(clean.length, idx + radius + 60);
  return `${start > 0 ? '…' : ''}${clean.slice(start, end)}${end < clean.length ? '…' : ''}`;
}

function scoreText(text: string, tokens: string[]): number {
  const lower = (text || '').toLowerCase();
  let score = 0;
  for (const t of tokens) {
    if (!t) continue;
    if (lower.includes(t)) score += 1;
    const firstWord = lower.split(/\W+/)[0];
    if (firstWord && t.startsWith(firstWord)) score += 0.25;
  }
  return score;
}

export function searchAll(query: string, src: SearchSource, limit = 60): SearchResult[] {
  const tokens = tokenize(query);
  if (!tokens.length) return [];
  const results: SearchResult[] = [];
  const consider = (r: Omit<SearchResult, 'score'>, fields: { title: string; body: string; weight?: number }) => {
    if (tokens.every((t) => (`${fields.title} ${fields.body}`).toLowerCase().includes(t))) {
      const score = scoreText(fields.title, tokens) * 3 + scoreText(fields.body, tokens) + (fields.weight ?? 0);
      results.push({ ...r, snippet: snippet(fields.body, tokens), score });
    }
  };

  for (const d of src.diary_dates) {
    const body = [d.intention, d.journalText || stripHtml(d.journalHtml ?? ''), d.highlights, d.accomplishments, d.outstanding, d.lessons, d.eveningReflection, ...(d.tags ?? []), blockText(d.blocks)].join(' ');
    consider({ id: d.id, type: 'diary', title: d.title || `Diary — ${d.date}`, snippet: '', date: d.date, route: `/diary/${d.date}` }, { title: `${d.title} ${d.date}`, body });
  }
  for (const e of src.entries) {
    const body = [e.title, e.contentText || stripHtml(e.contentHtml ?? ''), blockText(e.blocks), ...(e.tags ?? []), ...(e.categories ?? []), ...(e.people ?? []), e.date ?? ''].join(' ');
    consider({ id: e.id, type: 'entry', title: e.title || 'Untitled entry', snippet: '', date: e.date, route: e.date ? `/diary/${e.date}?entry=${e.id}` : `/inbox?entry=${e.id}` }, { title: e.title, body });
  }
  for (const t of src.tasks) {
    const body = [t.title, t.description, t.category, ...(t.tags ?? []), ...(t.subtasks ?? []).map((s) => s.title), t.dueDate ?? ''].join(' ');
    consider({ id: t.id, type: 'task', title: t.title, snippet: '', date: t.dueDate, route: `/tasks?task=${t.id}` }, { title: t.title, body });
  }
  for (const c of src.commitments) {
    const body = [c.description, c.person, c.organization, c.notes, c.expectedDate ?? '', c.followUpDate ?? ''].join(' ');
    consider({ id: c.id, type: 'commitment', title: `${c.person || c.organization || 'Commitment'} — ${c.description}`, snippet: '', date: c.expectedDate, route: `/commitments?commitment=${c.id}` }, { title: `${c.person} ${c.description}`, body });
  }
  for (const g of src.goals) {
    const body = [g.title, g.description, g.category, ...(g.milestones ?? []).map((m) => m.title), ...(g.updates ?? []).map((u) => u.text)].join(' ');
    consider({ id: g.id, type: 'goal', title: g.title, snippet: '', date: g.targetDate, route: `/goals?goal=${g.id}` }, { title: g.title, body });
  }
  for (const k of src.knowledge_items) {
    const body = [k.title, k.content, k.category, ...(k.tags ?? [])].join(' ');
    consider({ id: k.id, type: 'knowledge', title: k.title, snippet: '', date: null, route: `/knowledge?item=${k.id}` }, { title: k.title, body });
  }
  for (const d of src.knowledge_documents) {
    const body = [d.title, d.filename, d.category, ...(d.tags ?? []), d.extractedText?.slice(0, 50_000) ?? ''].join(' ');
    consider({ id: d.id, type: 'document', title: d.title || d.filename, snippet: '', date: null, route: `/knowledge?document=${d.id}` }, { title: d.title, body, weight: 0.2 });
  }
  for (const r of src.reports) {
    const body = [r.title, r.contentMarkdown, r.kind].join(' ');
    consider({ id: r.id, type: 'report', title: r.title, snippet: '', date: r.periodEnd, route: `/reports?report=${r.id}` }, { title: r.title, body });
  }
  return results.sort((a, b) => b.score - a.score).slice(0, limit);
}
