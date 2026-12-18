import type { SyncableEntityName } from '@ded/shared';
import { db } from './db';
import { saveRecord } from './records';
import { normalizeBackupRecords, type BackupPayload } from './backupFormat';

export interface RestoreResult {
  total: number;
  counts: Record<SyncableEntityName, number>;
}

export async function restoreBackup(ownerId: string, payload: BackupPayload): Promise<RestoreResult> {
  const normalized = normalizeBackupRecords(payload);
  if (normalized.total === 0) throw new Error('The backup does not contain any restorable records.');

  for (const entity of Object.keys(normalized.records) as SyncableEntityName[]) {
    for (const row of normalized.records[entity]) {
      await saveRecord(entity, row as any, ownerId, { silent: true });
    }
  }

  const restoredIds = new Set<string>();
  for (const rows of Object.values(normalized.records)) for (const row of rows) restoredIds.add(String(row.id));
  const conflicts = await db.conflicts.where('ownerId').equals(ownerId).toArray();
  const stale = conflicts.filter((c) => restoredIds.has(c.recordId)).map((c) => c.id);
  if (stale.length) await db.conflicts.bulkDelete(stale);

  return { total: normalized.total, counts: normalized.counts };
}
