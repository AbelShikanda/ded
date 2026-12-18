import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../../lib/db';
import { saveEntry } from '../../diary/model';
import { approveKnowledgeEntry, entryTextForKnowledge, knowledgeItemFromEntry, mergeKnowledgeDocument } from '../model';

let seq = 0;
function owner(): string {
  seq += 1;
  return `knowledge_model_owner_${Date.now()}_${seq}`;
}

beforeEach(async () => { if (!db.isOpen()) await db.open(); });

describe('knowledge approval model', () => {
  it('derives knowledge text from plain text, HTML fallback or block content', async () => {
    const uid = owner();
    const legacy = await saveEntry(uid, { date: null, title: 'Legacy', contentText: '', contentHtml: '<p>Legacy <b>HTML</b> body</p>' }, { silent: true });
    expect(entryTextForKnowledge(legacy)).toBe('Legacy HTML body');

    const blocks = await saveEntry(uid, {
      date: '2026-12-18', title: 'Block entry', contentText: '', contentHtml: '', mode: 'blocks',
      blocks: [
        { id: 'b1', type: 'heading', text: 'Plan', level: 2 },
        { id: 'b2', type: 'text', text: 'First line' },
        { id: 'b3', type: 'checklist', items: [{ id: 'i1', text: 'Done item', done: true }, { id: 'i2', text: 'Open item', done: false }] },
        { id: 'b4', type: 'link', text: 'Docs', url: 'https://example.com' },
      ],
    }, { silent: true });
    const text = entryTextForKnowledge(blocks);
    expect(text).toContain('## Plan');
    expect(text).toContain('First line');
    expect(text).toContain('- [x] Done item');
    expect(text).toContain('- [ ] Open item');
    expect(text).toContain('[Docs](https://example.com)');
  });

  it('copies approved entries into knowledge items without duplicating on repeat approval', async () => {
    const uid = owner();
    const entry = await saveEntry(uid, {
      date: '2026-12-18', title: 'Pricing policy', contentText: '', contentHtml: '', mode: 'blocks',
      blocks: [{ id: 'b1', type: 'text', text: 'Enterprise pricing starts at ten seats.' }],
      categories: ['Work'], tags: ['pricing', 'policy'],
      privacy: { aiAccessible: true, kbEligible: true, shareable: false, restricted: false },
      knowledgeStatus: 'pending',
    }, { silent: true });

    const preview = knowledgeItemFromEntry(entry, '2026-12-19T00:00:00.000Z');
    expect(preview).toMatchObject({
      type: 'note', title: 'Pricing policy', category: 'Work', tags: ['pricing', 'policy'], sourceEntryId: entry.id,
      status: 'approved', createdAt: '2026-12-19T00:00:00.000Z', metadata: { sourceDate: '2026-12-18' },
    });
    expect(preview.content).toContain('Enterprise pricing starts at ten seats.');
    expect(preview.privacy).toMatchObject({ aiAccessible: true, kbEligible: true, restricted: false });

    const first = await approveKnowledgeEntry(uid, entry);
    expect(first.created).toBe(true);
    expect(first.entry.knowledgeStatus).toBe('approved');
    expect(first.item.sourceEntryId).toBe(entry.id);

    const second = await approveKnowledgeEntry(uid, first.entry);
    expect(second.created).toBe(false);
    expect(second.item.id).toBe(first.item.id);
    const items = await db.knowledge_items.where('ownerId').equals(uid).toArray();
    expect(items).toHaveLength(1);
    const storedEntry = await db.entries.get(entry.id) as any;
    expect(storedEntry.knowledgeStatus).toBe('approved');
  });

  it('preserves restricted privacy when approving and scopes reuse per owner', async () => {
    const uid = owner();
    const other = owner();
    const restricted = await saveEntry(uid, {
      date: null, title: 'Sensitive note', contentText: 'Keep private.', knowledgeStatus: 'pending',
      privacy: { aiAccessible: true, kbEligible: true, shareable: false, restricted: true },
    }, { silent: true });
    const approved = await approveKnowledgeEntry(uid, restricted);
    expect(approved.item.privacy).toMatchObject({ kbEligible: true, restricted: true });

    const otherEntry = await saveEntry(other, { date: null, title: 'Sensitive note', contentText: 'Other owner', knowledgeStatus: 'pending' }, { silent: true });
    const otherFirst = await approveKnowledgeEntry(other, otherEntry);
    expect(otherFirst.created).toBe(true);
    expect(otherFirst.item.sourceEntryId).toBe(otherEntry.id);
    expect(otherFirst.item.id).not.toBe(approved.item.id);
  });

  it('merges remote document metadata without dropping cached extracted text or sync version', () => {
    const uid = owner();
    const existing = {
      id: 'doc_1', ownerId: uid, title: 'Old title', filename: 'brief.txt', mimeType: 'text/plain', size: 100,
      category: 'General', tags: [], processingStatus: 'ready', processingError: null, textLength: 50, chunkCount: 2,
      extractedText: 'cached extracted text', storageKey: 'fil_1', privacy: {} as any,
      createdAt: '2026-12-18T00:00:00.000Z', updatedAt: '2026-12-18T00:00:00.000Z', deletedAt: null, serverVersion: 4,
    } as any;
    const merged = mergeKnowledgeDocument(existing, { id: 'doc_1', title: 'New title', extractedText: undefined as any }, uid);
    expect(merged).toMatchObject({ title: 'New title', extractedText: 'cached extracted text', serverVersion: 4, ownerId: uid });
    const refreshed = mergeKnowledgeDocument(existing, { id: 'doc_1', extractedText: 'new extracted text' }, uid, 7);
    expect(refreshed).toMatchObject({ extractedText: 'new extracted text', serverVersion: 7 });
    const fresh = mergeKnowledgeDocument(undefined, { id: 'doc_2', title: 'Fresh' }, uid);
    expect(fresh).toMatchObject({ id: 'doc_2', ownerId: uid, extractedText: '', serverVersion: 0 });
  });
});
