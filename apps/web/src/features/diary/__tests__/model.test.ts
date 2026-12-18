import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { db } from '../../../lib/db';
import { listActive } from '../../../lib/records';
import {
  ensureDiaryDate, purgeEntryVersions, restoreEntryVersion, saveDiaryDate, saveEntry, snapshotEntryVersion,
} from '../model';

let ownerCounter = 0;
function owner(): string {
  ownerCounter += 1;
  return `owner_diary_model_${Date.now()}_${ownerCounter}`;
}

async function versionsFor(ownerId: string, entryId: string) {
  return (await db.entry_versions.where('ownerId').equals(ownerId).toArray())
    .filter((v) => v.entryId === entryId && !v.deletedAt)
    .sort((a, b) => a.versionNumber - b.versionNumber);
}

describe('diary model autosave and version history', () => {
  it('saves diary pages idempotently and preserves fields across partial saves', async () => {
    const uid = owner();
    const created = await ensureDiaryDate(uid, '2026-12-18', { silent: true });
    const same = await ensureDiaryDate(uid, '2026-12-18', { silent: true });
    expect(same.id).toBe(created.id);

    await saveDiaryDate(uid, '2026-12-18', { title: 'Launch day', journalText: 'First draft', mood: 7 }, { silent: true });
    const saved = await saveDiaryDate(uid, '2026-12-18', { eveningReflection: 'Calm finish' }, { silent: true });
    expect(saved).toMatchObject({ title: 'Launch day', journalText: 'First draft', mood: 7, eveningReflection: 'Calm finish' });
    const rows = await listActive('diary_dates', uid);
    expect(rows).toHaveLength(1);
  });

  it('derives entry word count and plain text, and enforces owner ownership', async () => {
    const uid = owner();
    const saved = await saveEntry(uid, { date: '2026-12-18', title: 'Notes', contentHtml: '<p>One two <strong>three</strong></p>', mode: 'rich' }, { silent: true });
    expect(saved.contentText).toBe('One two three');
    expect(saved.wordCount).toBe(3);
    await expect(saveEntry(owner(), { id: saved.id, date: null, title: 'Hijack' }, { silent: true })).rejects.toThrow(/another account/);
  });

  it('deduplicates identical snapshots and increments version numbers for changed content', async () => {
    const uid = owner();
    const entry = await saveEntry(uid, { date: '2026-12-18', title: 'Draft one', contentText: 'Alpha body' }, { silent: true });
    const v1 = await snapshotEntryVersion(uid, entry, 'manual');
    expect(v1?.versionNumber).toBe(1);
    expect(v1?.source).toBe('manual');

    const duplicate = await snapshotEntryVersion(uid, await db.entries.get(entry.id) as any, 'autosave');
    expect(duplicate?.id).toBe(v1?.id);
    expect(await versionsFor(uid, entry.id)).toHaveLength(1);

    entry.title = 'Draft two';
    entry.contentText = 'Beta body';
    const v2 = await snapshotEntryVersion(uid, entry, 'autosave');
    expect(v2).toMatchObject({ versionNumber: 2, source: 'autosave', title: 'Draft two', contentText: 'Beta body' });
    expect(await versionsFor(uid, entry.id)).toHaveLength(2);
  });

  it('snapshots the current entry before restoring an older version', async () => {
    const uid = owner();
    const initial = await saveEntry(uid, { date: '2026-12-18', title: 'Original', contentHtml: '<p>Original body</p>', contentText: 'Original body' }, { silent: true });
    const v1 = await snapshotEntryVersion(uid, initial, 'manual');
    await saveEntry(uid, { id: initial.id, date: '2026-12-18', title: 'Changed', contentHtml: '<p>Changed body</p>', contentText: 'Changed body' }, { silent: true });

    const restored = await restoreEntryVersion(uid, v1!);
    expect(restored).toMatchObject({ id: initial.id, title: 'Original', contentText: 'Original body' });
    const versions = await versionsFor(uid, initial.id);
    expect(versions).toHaveLength(2);
    expect(versions[1]).toMatchObject({ versionNumber: 2, source: 'manual', title: 'Changed', contentText: 'Changed body' });
  });

  it('does not restore a version into another account or a missing entry', async () => {
    const uid = owner();
    const entry = await saveEntry(uid, { date: null, title: 'Private', contentText: 'Mine' }, { silent: true });
    const version = await snapshotEntryVersion(uid, entry, 'manual');
    await expect(restoreEntryVersion(owner(), version!)).resolves.toBeNull();
    const orphan = { ...version!, entryId: 'ent_missing' };
    await expect(restoreEntryVersion(uid, orphan)).resolves.toBeNull();
  });

  it('purges only the deleted entry versions for the current owner', async () => {
    const uid = owner();
    const one = await saveEntry(uid, { date: null, title: 'One', contentText: 'First' }, { silent: true });
    const two = await saveEntry(uid, { date: null, title: 'Two', contentText: 'Second' }, { silent: true });
    await snapshotEntryVersion(uid, one, 'autosave');
    await snapshotEntryVersion(uid, two, 'autosave');

    await purgeEntryVersions(uid, one.id);
    expect(await versionsFor(uid, one.id)).toHaveLength(0);
    expect(await versionsFor(uid, two.id)).toHaveLength(1);
  });
});
