import { DEFAULT_PRIVACY, type DiaryBlock, type KnowledgeDocument, type KnowledgeItem } from '@ded/shared';
import { db, nowIso, type StoredEntry, type StoredKnowledgeDocument, type StoredKnowledgeItem } from '../../lib/db';
import { newId, stripHtml } from '../../lib/ids';
import { saveRecord } from '../../lib/records';
import { saveEntry } from '../diary/model';

export function entryTextForKnowledge(entry: Pick<StoredEntry, 'contentText' | 'contentHtml' | 'blocks'>): string {
  const plain = (entry.contentText ?? '').trim();
  if (plain) return plain;
  const html = stripHtml(entry.contentHtml ?? '');
  if (html) return html;
  return (entry.blocks ?? []).map((b: DiaryBlock) => blockText(b)).filter(Boolean).join('\n\n');
}

function blockText(b: DiaryBlock): string {
  switch (b.type) {
    case 'heading': return `${'#'.repeat(b.level ?? 2)} ${b.text ?? ''}`.trim();
    case 'checklist': return (b.items ?? []).map((it) => `- [${it.done ? 'x' : ' '}] ${it.text}`).join('\n');
    case 'quote': return `> ${b.text ?? ''}${b.attribution ? `\n>\n> — ${b.attribution}` : ''}`;
    case 'link': return `[${b.text || b.url || 'Link'}](${b.url ?? ''})`;
    case 'image': return b.caption ? `[Image: ${b.caption}]` : '';
    case 'document': return `[Document: ${b.caption || 'attachment'}]`;
    case 'voice': return `[Voice note${b.text ? `: ${b.text}` : ''}]`;
    case 'reference': return `[Reference: ${b.caption || b.refId || ''}]`;
    default: return b.text ?? '';
  }
}

export function knowledgeItemFromEntry(entry: StoredEntry, now = nowIso()): KnowledgeItem {
  return {
    id: newId('kni'), createdAt: now, updatedAt: now, deletedAt: null,
    type: 'note', title: entry.title || `Note from ${entry.date ?? 'Inbox'}`,
    content: entryTextForKnowledge(entry), tags: entry.tags ?? [],
    category: entry.categories?.[0] ?? 'General', sourceEntryId: entry.id, status: 'approved',
    privacy: { ...DEFAULT_PRIVACY, ...(entry.privacy ?? {}), kbEligible: true },
    metadata: { sourceDate: entry.date },
  };
}

export async function approveKnowledgeEntry(ownerId: string, entry: StoredEntry): Promise<{ item: StoredKnowledgeItem; entry: StoredEntry; created: boolean }> {
  const rows = await db.knowledge_items.where('ownerId').equals(ownerId).toArray();
  const existing = rows.find((k) => !k.deletedAt && k.sourceEntryId === entry.id);
  let item: StoredKnowledgeItem;
  let created = false;
  if (existing) {
    item = existing;
  } else {
    item = await saveRecord('knowledge_items', knowledgeItemFromEntry(entry) as any, ownerId) as StoredKnowledgeItem;
    created = true;
  }
  const updatedEntry = entry.knowledgeStatus === 'approved'
    ? entry
    : await saveEntry(ownerId, { id: entry.id, date: entry.date, knowledgeStatus: 'approved' });
  return { item, entry: updatedEntry, created };
}

export function mergeKnowledgeDocument(
  existing: StoredKnowledgeDocument | undefined,
  remote: Partial<KnowledgeDocument> & { id: string },
  ownerId: string,
  remoteVersion?: number,
): StoredKnowledgeDocument {
  return {
    ...(existing ?? {}),
    ...remote,
    ownerId,
    serverVersion: remoteVersion ?? existing?.serverVersion ?? 0,
    extractedText: remote.extractedText ?? existing?.extractedText ?? '',
  } as StoredKnowledgeDocument;
}
