import type { DB } from '../db/index.js';
import type { SourceRef, UserPreferences } from '@ded/shared';
import { isAiEligible, isKbEligible, normalizePrivacy } from '@ded/shared';
import { rowToData } from './sync.js';

export interface ContextOptions {
  query: string;
  includeRecords: boolean;
  includeKnowledge: boolean;
  includeDocuments: boolean;
  maxChars?: number;
}
export interface BuiltContext {
  text: string;
  sources: SourceRef[];
}

interface Candidate {
  kind: SourceRef['kind'];
  id: string;
  title: string;
  date: string | null;
  snippet: string;
  text: string;
  score: number;
}

function parseJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  try { return JSON.parse(String(value)) as T; } catch { return fallback; }
}
function daysAgo(dateStr: string | null | undefined): number {
  if (!dateStr) return 9999;
  const t = new Date(dateStr).getTime();
  if (Number.isNaN(t)) return 9999;
  return Math.max(0, (Date.now() - t) / 86_400_000);
}
function queryScore(query: string, text: string): number {
  const q = query.toLowerCase().trim();
  if (!q) return 0;
  const terms = q.split(/\s+/).filter((t) => t.length > 2).slice(0, 10);
  const hay = text.toLowerCase();
  let score = 0;
  if (hay.includes(q)) score += 12;
  for (const t of terms) {
    if (hay.includes(t)) score += 4;
  }
  return score;
}
function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}
function stripHtml(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}
function blocksToText(blocks: unknown): string {
  const arr = Array.isArray(blocks) ? blocks : [];
  return arr.map((b: any) => {
    if (b.type === 'checklist') return (b.items ?? []).map((i: any) => `[${i.done ? 'x' : ' '}] ${i.text}`).join('; ');
    if (b.type === 'link') return `${b.text ?? ''} ${b.url ?? ''}`;
    return b.text ?? b.caption ?? '';
  }).filter(Boolean).join('\n');
}

export function buildUserContext(db: DB, userId: string, prefs: UserPreferences, opts: ContextOptions): BuiltContext {
  const maxChars = opts.maxChars ?? 26_000;
  const candidates: Candidate[] = [];
  const recordAccess = prefs.ai.recordAccess;

  if (opts.includeRecords && recordAccess) {
    // Entries
    const entryRows = db.prepare(`SELECT * FROM diary_entries WHERE user_id = ? AND deleted_at IS NULL AND archived = 0
      ORDER BY updated_at DESC LIMIT 400`).all(userId) as any[];
    for (const row of entryRows) {
      const data = rowToData('entries', row) as any;
      if (!isAiEligible(data.privacy, true)) continue;
      const body = data.mode === 'blocks' ? blocksToText(data.blocks) : (data.contentText || stripHtml(data.contentHtml || ''));
      const combined = `${data.title ?? ''}\n${body}`;
      const score = queryScore(opts.query, combined) + (daysAgo(data.date ?? data.updatedAt) < 21 ? 2 : 0);
      candidates.push({
        kind: 'entry', id: data.id, title: data.title || 'Untitled entry', date: data.date,
        snippet: clip(body, 140),
        text: `Diary entry${data.date ? ` (${data.date})` : ' (undated inbox)'}: "${data.title || 'Untitled'}"${data.tags?.length ? ` [tags: ${data.tags.join(', ')}]` : ''}\n${clip(body, 1800)}`,
        score,
      });
    }

    // Daily journals
    const ddRows = db.prepare(`SELECT * FROM diary_dates WHERE user_id = ? AND deleted_at IS NULL ORDER BY date DESC LIMIT 200`).all(userId) as any[];
    for (const row of ddRows) {
      const data = rowToData('diary_dates', row) as any;
      if (!isAiEligible(data.privacy, true)) continue;
      const journal = data.journalMode === 'blocks' ? blocksToText(data.blocks) : (data.journalText || stripHtml(data.journalHtml || ''));
      const structured = [
        data.title ? `Title: ${data.title}` : '',
        data.intention ? `Intention: ${data.intention}` : '',
        journal ? `Journal: ${journal}` : '',
        data.highlights ? `Highlights: ${data.highlights}` : '',
        data.accomplishments ? `Accomplishments: ${data.accomplishments}` : '',
        data.outstanding ? `Outstanding: ${data.outstanding}` : '',
        data.lessons ? `Lessons: ${data.lessons}` : '',
        data.eveningReflection ? `Evening reflection: ${data.eveningReflection}` : '',
        data.mood ? `Mood: ${data.mood}/5` : '',
      ].filter(Boolean).join('\n');
      if (!structured) continue;
      const score = queryScore(opts.query, `${data.date} ${structured}`) + (daysAgo(data.date) < 14 ? 2 : 0);
      candidates.push({
        kind: 'diary_date', id: data.id, title: data.title || `Daily journal ${data.date}`, date: data.date,
        snippet: clip(journal || structured, 140),
        text: `Daily journal (${data.date}):\n${clip(structured, 1800)}`,
        score,
      });
    }

    // Tasks
    const taskRows = db.prepare(`SELECT * FROM tasks WHERE user_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 150`).all(userId) as any[];
    for (const row of taskRows) {
      const data = rowToData('tasks', row) as any;
      if (data.status === 'cancelled') continue;
      if (data.status === 'completed' && daysAgo(data.completedAt ?? data.updatedAt) > 45) continue;
      const sub = (data.subtasks ?? []).map((s: any) => `[${s.done ? 'x' : ' '}] ${s.title}`).join('; ');
      const line = `Task (${String(data.status).replace('_', ' ')}, ${data.priority} priority${data.dueDate ? `, due ${data.dueDate}` : ''}): ${data.title}${data.description ? ` — ${data.description}` : ''}${sub ? ` | Subtasks: ${sub}` : ''}`;
      candidates.push({
        kind: 'task', id: data.id, title: data.title, date: data.dueDate,
        snippet: clip(data.description || data.title, 140), text: clip(line, 700),
        score: queryScore(opts.query, line) + (data.dueDate && Math.abs(daysAgo(data.dueDate)) < 7 ? 2 : 0) + (data.status !== 'completed' ? 1 : 0),
      });
    }

    // Commitments
    const commitmentRows = db.prepare(`SELECT * FROM commitments WHERE user_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 100`).all(userId) as any[];
    for (const row of commitmentRows) {
      const data = rowToData('commitments', row) as any;
      const who = data.madeBy === 'me' ? 'I promised' : `${data.person || data.organization || 'They'} promised`;
      const line = `Commitment [${data.status}] ${who}: ${data.description}${data.person ? ` (person: ${data.person})` : ''}${data.organization ? ` (org: ${data.organization})` : ''}${data.expectedDate ? ` — expected ${data.expectedDate}` : ''}${data.followUpDate ? ` — follow up ${data.followUpDate}` : ''}${data.notes ? ` — notes: ${data.notes}` : ''}`;
      candidates.push({
        kind: 'commitment', id: data.id, title: clip(data.description, 80), date: data.expectedDate,
        snippet: clip(data.description, 140), text: clip(line, 700),
        score: queryScore(opts.query, line) + (data.status === 'open' ? 2 : 0),
      });
    }

    // Goals
    const goalRows = db.prepare(`SELECT * FROM goals WHERE user_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 60`).all(userId) as any[];
    for (const row of goalRows) {
      const data = rowToData('goals', row) as any;
      const milestones = (data.milestones ?? []).map((m: any) => `[${m.done ? 'x' : ' '}] ${m.title}${m.dueDate ? ` (${m.dueDate})` : ''}`).join('; ');
      const line = `Goal [${data.status}, ${data.progress}%] (${data.category}): ${data.title}${data.description ? ` — ${data.description}` : ''}${data.targetDate ? ` — target ${data.targetDate}` : ''}${milestones ? ` | Milestones: ${milestones}` : ''}`;
      candidates.push({
        kind: 'goal', id: data.id, title: data.title, date: data.targetDate,
        snippet: clip(data.description || data.title, 140), text: clip(line, 900),
        score: queryScore(opts.query, line) + (data.status === 'active' ? 1 : 0),
      });
    }
  }

  if (opts.includeKnowledge) {
    const itemRows = db.prepare(`SELECT * FROM knowledge_items WHERE user_id = ? AND deleted_at IS NULL AND status = 'approved' ORDER BY updated_at DESC LIMIT 150`).all(userId) as any[];
    for (const row of itemRows) {
      const data = rowToData('knowledge_items', row) as any;
      if (!isKbEligible(data.privacy) && !isAiEligible(data.privacy, true)) continue;
      const typeLabel = String(data.type).replace(/_/g, ' ');
      const line = `Knowledge item (${typeLabel}${data.category ? `, ${data.category}` : ''}): ${data.title}\n${data.content}`;
      candidates.push({
        kind: 'knowledge_item', id: data.id, title: data.title || typeLabel, date: data.updatedAt,
        snippet: clip(data.content, 140), text: clip(line, 2000),
        score: queryScore(opts.query, `${data.title} ${data.content}`),
      });
    }
  }

  if (opts.includeDocuments) {
    const docRows = db.prepare(`SELECT * FROM knowledge_documents WHERE user_id = ? AND deleted_at IS NULL AND processing_status = 'ready' ORDER BY updated_at DESC LIMIT 100`).all(userId) as any[];
    const allowedDocs = docRows.filter((row) => {
      const privacy = parseJson(row.privacy, normalizePrivacy(null));
      return isAiEligible(privacy, true);
    });
    const allowedIds = new Set(allowedDocs.map((d) => d.id));
    const terms = opts.query.toLowerCase().split(/\s+/).filter((t) => t.length > 2).slice(0, 6);
    const chunkMatches: any[] = [];
    for (const doc of allowedDocs) {
      const docChunks = db.prepare('SELECT chunk_index, content FROM knowledge_chunks WHERE user_id = ? AND document_id = ? ORDER BY chunk_index').all(userId, doc.id) as any[];
      if (!docChunks.length && doc.extracted_text) {
        docChunks.push({ chunk_index: 0, content: doc.extracted_text });
      }
      const matched = terms.length
        ? docChunks.filter((c) => terms.some((t) => String(c.content).toLowerCase().includes(t)))
        : docChunks.slice(0, 2);
      const picked = (matched.length ? matched : terms.length ? [] : docChunks.slice(0, 1)).slice(0, 3);
      for (const c of picked) {
        chunkMatches.push({ doc, chunkIndex: c.chunk_index, content: String(c.content), matched: matched.length > 0 });
      }
    }
    const orderedChunks = chunkMatches.sort((a, b) => Number(b.matched) - Number(a.matched) || daysAgo(a.doc.updated_at) - daysAgo(b.doc.updated_at)).slice(0, 30);
    for (const c of orderedChunks) {
      if (!allowedIds.has(c.doc.id)) continue;
      const title = c.doc.title || c.doc.filename;
      const line = `Document excerpt — "${title}" (${c.doc.filename}, part ${Number(c.chunkIndex) + 1}):\n${c.content}`;
      candidates.push({
        kind: 'document', id: c.doc.id, title, date: c.doc.updated_at,
        snippet: clip(c.content, 140), text: clip(line, 1500),
        score: queryScore(opts.query, `${title} ${c.content}`) + (c.matched ? 3 : 0),
      });
    }
  }

  // Sort: relevance first, then recency
  candidates.sort((a, b) => b.score - a.score || daysAgo(a.date) - daysAgo(b.date));

  const perKindCap: Record<string, number> = {
    entry: 45, diary_date: 28, task: 40, commitment: 35, goal: 25, knowledge_item: 30, document: 24, external: 10,
  };
  const counts: Record<string, number> = {};
  const selected: Candidate[] = [];
  let used = 0;
  for (const c of candidates) {
    if ((counts[c.kind] ?? 0) >= (perKindCap[c.kind] ?? 20)) continue;
    const cost = c.text.length + 12;
    if (used + cost > maxChars) continue;
    counts[c.kind] = (counts[c.kind] ?? 0) + 1;
    used += cost;
    selected.push(c);
  }

  const sources: SourceRef[] = [];
  const lines: string[] = [];
  selected.forEach((c, idx) => {
    const label = `S${idx + 1}`;
    sources.push({ id: label, kind: c.kind, title: c.title, date: c.date, snippet: c.snippet });
    lines.push(`[${label}] ${c.text}`);
  });
  return { text: lines.join('\n\n'), sources };
}
