import { DEFAULT_PRIVACY, type DiaryDate, type DiaryEntry, type DiaryTemplate, type EntryVersion } from '@ded/shared';
import { db, nowIso, type StoredDiaryDate, type StoredEntry, type StoredEntryVersion } from '../../lib/db';
import { diaryDateId, newId, stripHtml, wordCount } from '../../lib/ids';
import { saveRecord, deleteRecord } from '../../lib/records';
import { emitDataChange } from '../../lib/events';

export function todayStrLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export async function ensureDiaryDate(ownerId: string, date: string, opts: { silent?: boolean } = {}): Promise<StoredDiaryDate> {
  const id = diaryDateId(ownerId, date);
  const existing = await db.diary_dates.get(id) as StoredDiaryDate | undefined;
  if (existing && existing.ownerId === ownerId) {
    if (existing.deletedAt) return saveRecord('diary_dates', { ...existing, deletedAt: null } as any, ownerId, { silent: opts.silent });
    return existing;
  }
  const now = nowIso();
  const record: DiaryDate = {
    id, createdAt: now, updatedAt: now, deletedAt: null, date,
    title: '', intention: '', journalHtml: '', journalText: '', journalMode: 'rich', blocks: [],
    highlights: '', accomplishments: '', outstanding: '', lessons: '', mood: null, rating: null,
    eveningReflection: '', tags: [], privacy: structuredClone(DEFAULT_PRIVACY),
  };
  return saveRecord('diary_dates', record as any, ownerId, { silent: opts.silent });
}

export async function getDiaryDate(ownerId: string, date: string): Promise<StoredDiaryDate | undefined> {
  const id = diaryDateId(ownerId, date);
  const row = await db.diary_dates.get(id) as StoredDiaryDate | undefined;
  return row && row.ownerId === ownerId && !row.deletedAt ? row : undefined;
}

export interface EntryInput {
  id?: string;
  date: string | null;
  time?: string | null;
  title?: string;
  contentHtml?: string;
  contentText?: string;
  mode?: 'rich' | 'blocks';
  blocks?: DiaryEntry['blocks'];
  categories?: string[];
  tags?: string[];
  people?: string[];
  status?: DiaryEntry['status'];
  archived?: boolean;
  privacy?: DiaryEntry['privacy'];
  knowledgeStatus?: DiaryEntry['knowledgeStatus'];
  attachments?: DiaryEntry['attachments'];
  linkedTaskIds?: string[];
  linkedCommitmentIds?: string[];
  linkedGoalIds?: string[];
}

export function composeEntry(ownerId: string, input: EntryInput, existing?: Partial<DiaryEntry>): DiaryEntry {
  const now = nowIso();
  const contentHtml = input.contentHtml ?? existing?.contentHtml ?? '';
  const contentText = input.contentText ?? existing?.contentText ?? stripHtml(contentHtml);
  const record: DiaryEntry = {
    id: input.id ?? existing?.id ?? newId('ent'),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    deletedAt: existing?.deletedAt ?? null,
    date: input.date !== undefined ? input.date : (existing?.date ?? null),
    time: input.time !== undefined ? input.time : (existing?.time ?? null),
    title: input.title ?? existing?.title ?? '',
    contentHtml, contentText,
    mode: input.mode ?? existing?.mode ?? 'rich',
    blocks: input.blocks ?? existing?.blocks ?? [],
    categories: input.categories ?? existing?.categories ?? [],
    tags: input.tags ?? existing?.tags ?? [],
    people: input.people ?? existing?.people ?? [],
    status: input.status ?? existing?.status ?? 'draft',
    archived: input.archived ?? existing?.archived ?? false,
    privacy: input.privacy ?? existing?.privacy ?? structuredClone(DEFAULT_PRIVACY),
    knowledgeStatus: input.knowledgeStatus ?? existing?.knowledgeStatus ?? 'none',
    attachments: input.attachments ?? existing?.attachments ?? [],
    linkedTaskIds: input.linkedTaskIds ?? existing?.linkedTaskIds ?? [],
    linkedCommitmentIds: input.linkedCommitmentIds ?? existing?.linkedCommitmentIds ?? [],
    linkedGoalIds: input.linkedGoalIds ?? existing?.linkedGoalIds ?? [],
    wordCount: wordCount(contentText),
  };
  return record;
}

export async function saveEntry(ownerId: string, input: EntryInput & { id?: string }, opts: { silent?: boolean } = {}): Promise<StoredEntry> {
  const existing = input.id ? (await db.entries.get(input.id) as StoredEntry | undefined) : undefined;
  if (existing && existing.ownerId !== ownerId) throw new Error('Entry belongs to another account');
  const record = composeEntry(ownerId, input, existing);
  return saveRecord('entries', record as any, ownerId, { silent: opts.silent });
}

export async function deleteEntry(ownerId: string, id: string): Promise<void> {
  await deleteRecord('entries', id, ownerId);
}

export async function snapshotEntryVersion(ownerId: string, entry: StoredEntry, source: EntryVersion['source'] = 'autosave'): Promise<StoredEntryVersion | null> {
  const versions = await db.entry_versions.where('ownerId').equals(ownerId).toArray();
  const forEntry = versions.filter((v) => v.entryId === entry.id && !v.deletedAt).sort((a, b) => b.versionNumber - a.versionNumber);
  const last = forEntry[0];
  const same = last && last.title === entry.title && last.contentHtml === entry.contentHtml && last.contentText === entry.contentText && JSON.stringify(last.blocks) === JSON.stringify(entry.blocks) && last.mode === entry.mode;
  if (same) return last;
  const now = nowIso();
  const version: EntryVersion = {
    id: newId('ver'), createdAt: now, updatedAt: now, deletedAt: null,
    entryId: entry.id, versionNumber: (last?.versionNumber ?? 0) + 1,
    title: entry.title, contentHtml: entry.contentHtml, contentText: entry.contentText, mode: entry.mode, blocks: entry.blocks, source,
  };
  return saveRecord('entry_versions', version as any, ownerId) as Promise<StoredEntryVersion>;
}

export async function restoreEntryVersion(ownerId: string, version: StoredEntryVersion): Promise<StoredEntry | null> {
  const entry = await db.entries.get(version.entryId) as StoredEntry | undefined;
  if (!entry || entry.ownerId !== ownerId) return null;
  await snapshotEntryVersion(ownerId, entry, 'manual');
  return saveEntry(ownerId, {
    id: entry.id, date: entry.date, title: version.title, contentHtml: version.contentHtml, contentText: version.contentText, mode: version.mode, blocks: version.blocks,
  });
}

export function templateToPatch(tpl: DiaryTemplate): Partial<DiaryDate> {
  const c = tpl.content;
  const patch: Partial<DiaryDate> = {};
  if (c.dailyTitle) patch.title = c.dailyTitle;
  if (c.intention) patch.intention = c.intention;
  let html = c.journalHtml ?? '';
  if (c.gaps?.length) html += c.gaps.map((g) => `<h2>${escapeHtml(g.title)}</h2><p>${escapeHtml(g.placeholder)}</p>`).join('');
  if (html) patch.journalHtml = html;
  patch.journalText = stripHtml(patch.journalHtml ?? '');
  if (c.blocks?.length) patch.blocks = structuredClone(c.blocks);
  return patch;
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function diaryExportMarkdown(d: DiaryDate, entries: DiaryEntry[]): string {
  const lines: string[] = [`# ${d.title || d.date}`, '', `_${d.date}_`, ''];
  if (d.intention) lines.push(`**Intention:** ${d.intention}`, '');
  const body = d.journalHtml ? stripHtml(d.journalHtml) : '';
  if (body) lines.push(body, '');
  const sections: [string, string][] = [
    ['Highlights', d.highlights], ['Accomplishments', d.accomplishments], ['Outstanding', d.outstanding], ['Lessons', d.lessons], ['Evening reflection', d.eveningReflection],
  ];
  for (const [label, value] of sections) if (value) lines.push(`## ${label}`, '', value, '');
  if (d.blocks?.length) {
    lines.push('## Notes', '');
    for (const b of d.blocks) lines.push(blockToMarkdown(b), '');
  }
  if (entries.length) {
    lines.push('## Entries', '');
    for (const e of entries) lines.push(`### ${e.time ? e.time + ' — ' : ''}${e.title || 'Untitled'}`, '', e.contentText, '');
  }
  return lines.join('\n');
}

import type { DiaryBlock } from '@ded/shared';
export function blockToMarkdown(b: DiaryBlock): string {
  switch (b.type) {
    case 'heading': return `${'#'.repeat(b.level ?? 2)} ${b.text ?? ''}`;
    case 'checklist': return (b.items ?? []).map((it) => `- [${it.done ? 'x' : ' '}] ${it.text}`).join('\n');
    case 'quote': return `> ${b.text ?? ''}${b.attribution ? `\n>\n> — ${b.attribution}` : ''}`;
    case 'link': return `[${b.text || b.url || 'Link'}](${b.url ?? ''})`;
    case 'image': return `[Image${b.caption ? `: ${b.caption}` : ''}]`;
    case 'document': return `[Document: ${b.caption || 'attachment'}]`;
    case 'voice': return `[Voice note${b.text ? `: ${b.text}` : ''}]`;
    case 'reference': return `[Reference: ${b.caption || b.refId || ''}]`;
    default: return b.text ?? '';
  }
}

export async function purgeEntryVersions(ownerId: string, entryId: string): Promise<void> {
  const versions = (await db.entry_versions.where('ownerId').equals(ownerId).toArray()).filter((v) => v.entryId === entryId);
  for (const v of versions) await deleteRecord('entry_versions', v.id, ownerId);
  emitDataChange(ownerId, ['entry_versions']);
}

export async function saveDiaryDate(ownerId: string, date: string, patch: Partial<DiaryDate>, opts: { silent?: boolean } = {}): Promise<StoredDiaryDate> {
  const rec = await ensureDiaryDate(ownerId, date, { silent: true });
  return saveRecord('diary_dates', {
    title: patch.title ?? rec.title, intention: patch.intention ?? rec.intention,
    journalHtml: patch.journalHtml ?? rec.journalHtml, journalText: patch.journalText ?? rec.journalText,
    journalMode: patch.journalMode ?? rec.journalMode, blocks: patch.blocks ?? rec.blocks,
    highlights: patch.highlights ?? rec.highlights, accomplishments: patch.accomplishments ?? rec.accomplishments,
    outstanding: patch.outstanding ?? rec.outstanding, lessons: patch.lessons ?? rec.lessons,
    mood: patch.mood !== undefined ? patch.mood : rec.mood, rating: patch.rating !== undefined ? patch.rating : rec.rating,
    eveningReflection: patch.eveningReflection ?? rec.eveningReflection, tags: patch.tags ?? rec.tags,
    privacy: patch.privacy ?? rec.privacy,
    id: rec.id, date, createdAt: rec.createdAt, deletedAt: null,
  } as any, ownerId, opts);
}
