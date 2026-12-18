import type { DB } from '../db/index.js';
import { nextSeq } from '../db/index.js';
import {
  SYNC_ENTITIES, SYNCABLE_ENTITIES, entitySchemas,
  type SyncPushOp, type SyncPushResult, type SyncConflict, type SyncRecord, type SyncPullResult,
  type SyncableEntityName,
} from '@ded/shared';

const snake = (s: string) => s.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
const camel = (s: string) => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());

function toColumnValue(type: string, value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (type === 'json') return JSON.stringify(value);
  if (type === 'bool') return value ? 1 : 0;
  if (type === 'number') return typeof value === 'number' ? value : null;
  return String(value);
}

function fromColumnValue(type: string, value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (type === 'json') {
    try { return JSON.parse(String(value)); } catch { return null; }
  }
  if (type === 'bool') return Boolean(value);
  return value;
}

export function rowToData(entity: SyncableEntityName, row: Record<string, any>): Record<string, unknown> {
  const def = SYNC_ENTITIES[entity];
  const data: Record<string, unknown> = {
    id: row.id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? null,
  };
  for (const [field, type] of Object.entries(def.fields)) {
    data[field] = fromColumnValue(type, row[snake(field)]);
  }
  return data;
}

export function rowToRecord(entity: SyncableEntityName, row: Record<string, any>): SyncRecord {
  return {
    entity,
    id: row.id,
    data: rowToData(entity, row),
    version: row.version,
    deletedAt: row.deleted_at ?? null,
    updatedAt: row.updated_at,
    seq: row.seq,
  };
}

export function getOwnedRow(db: DB, entity: SyncableEntityName, userId: string, id: string): Record<string, any> | undefined {
  const table = SYNC_ENTITIES[entity].table;
  return db.prepare(`SELECT * FROM ${table} WHERE id = ? AND user_id = ?`).get(id, userId) as Record<string, any> | undefined;
}

export function listOwnedRows(db: DB, entity: SyncableEntityName, userId: string, includeDeleted = false): Record<string, any>[] {
  const table = SYNC_ENTITIES[entity].table;
  const where = includeDeleted ? 'user_id = ?' : 'user_id = ? AND deleted_at IS NULL';
  return db.prepare(`SELECT * FROM ${table} WHERE ${where} ORDER BY updated_at DESC`).all(userId) as Record<string, any>[];
}

function domainEqual(entity: SyncableEntityName, incoming: Record<string, unknown>, existing: Record<string, unknown>): boolean {
  const fields = Object.keys(SYNC_ENTITIES[entity].fields);
  for (const f of fields) {
    const a = incoming[f] ?? null;
    const b = existing[f] ?? null;
    if (JSON.stringify(a) !== JSON.stringify(b)) return false;
  }
  return (incoming.deletedAt ?? null) === (existing.deletedAt ?? null);
}

function collectBindColumns(entity: SyncableEntityName, data: Record<string, unknown>) {
  const def = SYNC_ENTITIES[entity];
  const cols: string[] = [];
  const vals: unknown[] = [];
  for (const [field, type] of Object.entries(def.fields)) {
    cols.push(snake(field));
    vals.push(toColumnValue(type, data[field]));
  }
  return { cols, vals };
}

export function pushSyncOps(db: DB, userId: string, ops: SyncPushOp[]): SyncPushResult {
  const applied: SyncPushResult['applied'] = [];
  const conflicts: SyncConflict[] = [];
  const errors: SyncPushResult['errors'] = [];
  let cursor = 0;

  const runOne = db.transaction((op: SyncPushOp) => {
    if (!SYNCABLE_ENTITIES.includes(op.entity)) {
      errors.push({ entity: String(op.entity), id: String(op.id), error: 'Unknown entity' });
      return;
    }
    const def = SYNC_ENTITIES[op.entity];
    const schema = entitySchemas[op.entity];
    const existing = getOwnedRow(db, op.entity, userId, op.id);
    if (existing && existing.user_id !== userId) {
      errors.push({ entity: op.entity, id: op.id, error: 'Forbidden' });
      return;
    }

    const existingRecord = existing ? rowToRecord(op.entity, existing) : null;

    if (op.op === 'delete') {
      const now = new Date().toISOString();
      const deletedAt = op.clientUpdatedAt ?? now;
      if (!existing) {
        const seq = nextSeq(db);
        db.prepare(
          `INSERT INTO ${def.table} (id, user_id, created_at, updated_at, deleted_at, version, seq) VALUES (?, ?, ?, ?, ?, 1, ?)`
        ).run(op.id, userId, deletedAt, deletedAt, deletedAt, seq);
        applied.push({ entity: op.entity, id: op.id, version: 1, seq });
        cursor = Math.max(cursor, seq);
        return;
      }
      if (existingRecord!.deletedAt) {
        applied.push({ entity: op.entity, id: op.id, version: existing!.version, seq: existing!.seq });
        cursor = Math.max(cursor, existing!.seq);
        return;
      }
      if (!op.force && op.baseVersion !== existing.version) {
        conflicts.push({ entity: op.entity, id: op.id, server: existingRecord!, client: null });
        return;
      }
      const seq = nextSeq(db);
      db.prepare(`UPDATE ${def.table} SET deleted_at = ?, updated_at = ?, version = version + 1, seq = ? WHERE id = ? AND user_id = ?`)
        .run(deletedAt, now, seq, op.id, userId);
      applied.push({ entity: op.entity, id: op.id, version: existing.version + 1, seq });
      cursor = Math.max(cursor, seq);
      return;
    }

    const payload = { ...(op.data ?? {}), id: op.id } as Record<string, unknown>;
    const parsed = schema.safeParse(payload);
    if (!parsed.success) {
      errors.push({ entity: op.entity, id: op.id, error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
      return;
    }
    const data = parsed.data as Record<string, unknown>;
    delete data.serverVersion;

    if (!existing) {
      const seq = nextSeq(db);
      const now = new Date().toISOString();
      const createdAt = typeof data.createdAt === 'string' ? data.createdAt : now;
      const updatedAt = typeof data.updatedAt === 'string' ? data.updatedAt : now;
      const { cols, vals } = collectBindColumns(op.entity, data);
      const allCols = ['id', 'user_id', 'created_at', 'updated_at', 'deleted_at', 'version', 'seq', ...cols];
      const allVals = [op.id, userId, createdAt, updatedAt, data.deletedAt ?? null, 1, seq, ...vals];
      db.prepare(`INSERT INTO ${def.table} (${allCols.join(', ')}) VALUES (${allCols.map(() => '?').join(', ')})`).run(...allVals);
      applied.push({ entity: op.entity, id: op.id, version: 1, seq });
      cursor = Math.max(cursor, seq);
      return;
    }

    if (!op.force && op.baseVersion !== existing.version) {
      if (existingRecord && domainEqual(op.entity, data, existingRecord.data)) {
        applied.push({ entity: op.entity, id: op.id, version: existing.version, seq: existing.seq });
        cursor = Math.max(cursor, existing.seq);
        return;
      }
      conflicts.push({ entity: op.entity, id: op.id, server: existingRecord!, client: data });
      return;
    }

    const seq = nextSeq(db);
    const now = new Date().toISOString();
    const { cols, vals } = collectBindColumns(op.entity, data);
    const sets = ['updated_at = ?', 'deleted_at = ?', 'version = version + 1', 'seq = ?', ...cols.map((c) => `${c} = ?`)];
    db.prepare(`UPDATE ${def.table} SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`)
      .run(typeof data.updatedAt === 'string' ? data.updatedAt : now, data.deletedAt ?? null, seq, ...vals, op.id, userId);
    applied.push({ entity: op.entity, id: op.id, version: existing.version + 1, seq });
    cursor = Math.max(cursor, seq);
  });

  for (const op of ops.slice(0, 250)) {
    try {
      runOne(op);
    } catch (err: any) {
      errors.push({ entity: String(op.entity), id: String(op.id), error: err?.message ?? 'Sync error' });
    }
  }
  return { applied, conflicts, errors, cursor };
}

export function pullSyncChanges(db: DB, userId: string, since: number, limit = 300): SyncPullResult {
  const safeLimit = Math.max(1, Math.min(500, limit));
  const all: SyncRecord[] = [];
  for (const entity of SYNCABLE_ENTITIES) {
    const table = SYNC_ENTITIES[entity].table;
    const rows = db.prepare(`SELECT * FROM ${table} WHERE user_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?`).all(userId, since, safeLimit + 1) as Record<string, any>[];
    for (const row of rows) all.push(rowToRecord(entity, row));
  }
  all.sort((a, b) => a.seq - b.seq);
  const records = all.slice(0, safeLimit);
  const cursor = records.length > 0 ? records[records.length - 1].seq : since;
  const hasMore = all.length > records.length;
  return { records, cursor, hasMore };
}
