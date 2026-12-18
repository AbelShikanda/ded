import { describe, expect, it } from 'vitest';
import { normalizeBackupRecords, parseBackupJson } from '../backupFormat';

const payload = {
  format: 'digital-executive-diary-export',
  formatVersion: 1,
  preferences: { theme: 'paper' },
  data: {
    entries: [
      { id: 'ent_1', title: 'Restored entry', contentText: 'hello', ownerId: 'other', serverVersion: 9, privateExtra: 'drop me', createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 'ent_2', title: 'Deleted entry', deletedAt: '2026-02-01T00:00:00.000Z' },
      { id: 'ent_3', title: 'Duplicate id' },
      { id: 'ent_3', title: 'Duplicate id again' },
      { title: 'No id' },
    ],
    tasks: [{ id: 'tsk_1', title: 'Follow up', status: 'open' }],
  },
};

describe('backup format', () => {
  it('parses a server-format export', () => {
    const parsed = parseBackupJson(JSON.stringify(payload));
    expect(parsed.preferences).toEqual({ theme: 'paper' });
  });

  it('normalizes records, strips non-entity fields, drops tombstones and duplicates', () => {
    const result = normalizeBackupRecords(payload);
    expect(result.total).toBe(3);
    expect(result.counts.entries).toBe(2);
    expect(result.records.entries[0]).toMatchObject({ id: 'ent_1', title: 'Restored entry', createdAt: '2026-01-01T00:00:00.000Z' });
    expect(result.records.entries[0]).not.toHaveProperty('ownerId');
    expect(result.records.entries[0]).not.toHaveProperty('serverVersion');
    expect(result.records.entries[0]).not.toHaveProperty('privateExtra');
    expect(result.records.entries.map((r) => r.id)).toEqual(['ent_1', 'ent_3']);
  });

  it('also reads legacy local-mode exports with entity arrays at the top level', () => {
    const result = normalizeBackupRecords({ entries: [{ id: 'ent_legacy', title: 'Local export' }] });
    expect(result.total).toBe(1);
    expect(result.records.entries[0].title).toBe('Local export');
  });

  it('rejects invalid JSON, unsupported formats and newer format versions', () => {
    expect(() => parseBackupJson('not json')).toThrow(/valid JSON/);
    expect(() => parseBackupJson(JSON.stringify({ format: 'something-else' }))).toThrow(/Unsupported/);
    expect(() => parseBackupJson(JSON.stringify({ format: 'digital-executive-diary-export', formatVersion: 2 }))).toThrow(/newer version/);
    expect(() => parseBackupJson(JSON.stringify({ hello: 'world' }))).toThrow(/No Executive Diary records/);
  });
});
