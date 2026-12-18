import { SYNC_ENTITIES, SYNCABLE_ENTITIES, type SyncableEntityName } from '@ded/shared';

export const BACKUP_FORMAT = 'digital-executive-diary-export';

export interface BackupPayload {
  format?: string;
  formatVersion?: number;
  exportedAt?: string;
  user?: Record<string, unknown>;
  preferences?: Record<string, unknown>;
  profile?: Record<string, unknown>;
  data?: Record<string, unknown>;
  notifications?: unknown[];
  [key: string]: unknown;
}

export interface NormalizedBackup {
  records: Record<SyncableEntityName, Record<string, unknown>[]>;
  counts: Record<SyncableEntityName, number>;
  total: number;
}

export function parseBackupJson(text: string): BackupPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON. Choose a backup exported from Executive Diary.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('That file is not an Executive Diary backup.');
  }
  const payload = parsed as BackupPayload;
  if (payload.format !== undefined && payload.format !== BACKUP_FORMAT) {
    throw new Error('Unsupported backup format. Choose a JSON export from Executive Diary.');
  }
  if (payload.formatVersion !== undefined && Number(payload.formatVersion) > 1) {
    throw new Error('This backup was created by a newer version of Executive Diary.');
  }
  const normalized = normalizeBackupRecords(payload);
  if (normalized.total === 0 && payload.format !== BACKUP_FORMAT) {
    throw new Error('No Executive Diary records were found in that file.');
  }
  return payload;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function normalizeBackupRecords(payload: BackupPayload): NormalizedBackup {
  const source = isRecord(payload.data) ? payload.data : payload;
  const records = {} as Record<SyncableEntityName, Record<string, unknown>[]>;
  const counts = {} as Record<SyncableEntityName, number>;
  let total = 0;

  for (const entity of SYNCABLE_ENTITIES) {
    const rows = Array.isArray(source[entity]) ? source[entity] as unknown[] : [];
    const allowed = SYNC_ENTITIES[entity].fields;
    const cleaned: Record<string, unknown>[] = [];
    const seen = new Set<string>();
    for (const raw of rows) {
      if (!isRecord(raw) || typeof raw.id !== 'string' || !raw.id.trim()) continue;
      if (raw.deletedAt) continue;
      const id = raw.id.trim();
      if (seen.has(id)) continue;
      seen.add(id);
      const row: Record<string, unknown> = { id };
      if (typeof raw.createdAt === 'string') row.createdAt = raw.createdAt;
      if (typeof raw.updatedAt === 'string') row.updatedAt = raw.updatedAt;
      for (const field of Object.keys(allowed)) {
        const value = raw[field];
        if (value !== undefined && value !== null) row[field] = value;
      }
      cleaned.push(row);
    }
    records[entity] = cleaned;
    counts[entity] = cleaned.length;
    total += cleaned.length;
  }
  return { records, counts, total };
}
