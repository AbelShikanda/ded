import { SYNC_ENTITIES, type SyncableEntityName } from '@ded/shared';
import { db, nowIso, type StoredFile } from './db';
import { emitDataChange } from './events';
import { newId } from './ids';
import { api } from '../api/client';

export function stripStoredFields(entity: SyncableEntityName, row: Record<string, any>): Record<string, unknown> {
  const def = SYNC_ENTITIES[entity];
  const out: Record<string, unknown> = {
    id: row.id,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    deletedAt: row.deletedAt ?? null,
  };
  for (const field of Object.keys(def.fields)) {
    if (row[field] !== undefined) out[field] = row[field];
  }
  return out;
}

export function recordToPushData(entity: SyncableEntityName, row: Record<string, any>): Record<string, unknown> {
  return stripStoredFields(entity, row);
}

async function enqueueOp(ownerId: string, entity: SyncableEntityName, recordId: string, op: 'upsert' | 'delete', baseVersion: number): Promise<void> {
  const key = `${ownerId}:${entity}:${recordId}`;
  const existing = await db.outbox.get(key);
  await db.outbox.put({
    id: key, ownerId, entity, recordId, op,
    baseVersion: existing ? existing.baseVersion : baseVersion,
    forced: existing?.forced,
    queuedAt: nowIso(),
    attempts: 0,
    lastError: null,
  });
}

export interface SaveOptions {
  queue?: boolean;
  silent?: boolean;
  bumpUpdatedAt?: boolean;
  baseVersionOverride?: number;
}

export async function saveRecord<T extends Record<string, any>>(
  entity: SyncableEntityName, input: T & { id: string }, ownerId: string, opts: SaveOptions = {}
): Promise<T & { ownerId: string; serverVersion: number }> {
  const table = db.table(entity);
  const existing = await table.get(input.id) as any;
  if (existing && existing.ownerId && existing.ownerId !== ownerId) {
    throw new Error('Record belongs to another account');
  }
  const now = nowIso();
  const record: any = {
    ...(existing ?? {}),
    ...input,
    id: input.id,
    ownerId,
    createdAt: input.createdAt ?? existing?.createdAt ?? now,
    updatedAt: opts.bumpUpdatedAt === false ? (input.updatedAt ?? existing?.updatedAt ?? now) : now,
    deletedAt: input.deletedAt ?? existing?.deletedAt ?? null,
    serverVersion: existing?.serverVersion ?? 0,
  };
  await db.transaction('rw', table, db.outbox, async () => {
    await table.put(record);
    if (opts.queue !== false) {
      await enqueueOp(ownerId, entity, record.id, 'upsert', opts.baseVersionOverride ?? existing?.serverVersion ?? 0);
    }
  });
  if (!opts.silent) emitDataChange(ownerId, [entity]);
  return record;
}

export async function deleteRecord(entity: SyncableEntityName, id: string, ownerId: string): Promise<void> {
  const table = db.table(entity);
  const existing = await table.get(id) as any;
  if (!existing || existing.ownerId !== ownerId) return;
  const now = nowIso();
  await db.transaction('rw', table, db.outbox, async () => {
    await table.put({ ...existing, deletedAt: now, updatedAt: now });
    await enqueueOp(ownerId, entity, id, 'delete', existing.serverVersion ?? 0);
  });
  emitDataChange(ownerId, [entity]);
}

export async function listActive<T = any>(entity: SyncableEntityName, ownerId: string): Promise<T[]> {
  const rows = await db.table(entity).where('ownerId').equals(ownerId).toArray();
  return rows.filter((r: any) => !r.deletedAt) as T[];
}

export async function getOwned<T = any>(entity: SyncableEntityName, id: string, ownerId: string): Promise<T | undefined> {
  const row = await db.table(entity).get(id) as any;
  if (!row || row.ownerId !== ownerId || row.deletedAt) return undefined;
  return row as T;
}

export async function getAllOwnedRaw(entity: SyncableEntityName, ownerId: string): Promise<any[]> {
  return db.table(entity).where('ownerId').equals(ownerId).toArray();
}

// ---------- Local files ----------
export async function storeLocalFile(ownerId: string, blob: Blob, name: string, mime: string): Promise<StoredFile> {
  const file: StoredFile = {
    id: newId('fil'), ownerId, name, mime, size: blob.size, blob, uploaded: false, serverId: null, createdAt: nowIso(),
  };
  await db.files.put(file);
  return file;
}
export async function getLocalFile(ownerId: string, id: string): Promise<StoredFile | undefined> {
  const file = await db.files.get(id);
  return file && file.ownerId === ownerId ? file : undefined;
}
export async function deleteLocalFile(ownerId: string, id: string): Promise<void> {
  const file = await db.files.get(id);
  if (file && file.ownerId === ownerId) await db.files.delete(id);
}

/** Store a file locally and, when connected to the backend, mirror it server-side so shared records can serve the binary. */
export async function storeAndUploadFile(ownerId: string, blob: Blob, name: string, mime: string, mode: 'server' | 'local'): Promise<{ id: string; name: string; mime: string; size: number; storageKey?: string | null }> {
  let file = await storeLocalFile(ownerId, blob, name, mime);
  if (mode === 'server' && navigator.onLine) {
    try {
      const upload = await api.files.upload(blob, name);
      await db.files.delete(file.id);
      file = { ...file, id: upload.file.id, serverId: upload.file.id, uploaded: true };
      await db.files.put(file);
      return { id: upload.file.id, name: upload.file.name, mime: upload.file.mime, size: upload.file.size, storageKey: upload.file.storageKey };
    } catch {
      // Keep local copy; attachment remains device-local until re-attached online.
    }
  }
  return { id: file.id, name: file.name, mime: file.mime, size: file.size, storageKey: null };
}
