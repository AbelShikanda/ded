import type { SyncPushOp, SyncableEntityName, SyncRecord } from '@ded/shared';
import { api, ApiError } from '../api/client';
import { db, ENTITY_ID_PREFIX, getSetting, nowIso, setSetting, type ConflictItem, type OutboxItem } from './db';
import { emitDataChange, subscribeData } from './events';
import { newId } from './ids';
import { recordToPushData } from './records';
import { useSyncStore } from '../state/sync';
import { useAuthStore } from '../state/auth';

interface EngineHandle {
  ownerId: string;
  debounceTimer: ReturnType<typeof setTimeout> | null;
  pollTimer: ReturnType<typeof setInterval>;
  unsubData: () => void;
  onlineHandler: () => void;
  prefsHandler: () => void;
  running: boolean;
}
let engine: EngineHandle | null = null;

export async function pendingCount(ownerId: string): Promise<number> {
  if (!db.isOpen()) return 0;
  return db.outbox.where('ownerId').equals(ownerId).count();
}
export async function loadConflicts(ownerId: string): Promise<ConflictItem[]> {
  if (!db.isOpen()) return [];
  return db.conflicts.where('ownerId').equals(ownerId).toArray();
}
export async function refreshSyncStatus(): Promise<void> {
  if (!engine) return;
  const ownerId = engine.ownerId;
  const auth = useAuthStore.getState();
  const pending = await pendingCount(ownerId);
  const conflicts = await loadConflicts(ownerId);
  const lastSyncedAt = (await getSetting<string>(ownerId, 'lastSyncedAt')) ?? useSyncStore.getState().lastSyncedAt;
  const state: any = auth.mode === 'local' ? 'local' : !navigator.onLine ? 'offline' : useSyncStore.getState().state === 'syncing' ? 'syncing' : useSyncStore.getState().state === 'error' && pending > 0 ? 'error' : 'idle';
  useSyncStore.setState({ state, pending, conflicts, lastSyncedAt });
}

export function startSyncEngine(ownerId: string): void {
  stopSyncEngine();
  const handle: EngineHandle = {
    ownerId,
    debounceTimer: null, running: false,
    pollTimer: setInterval(() => { scheduleSync(0); }, 30_000),
    unsubData: () => {}, onlineHandler: () => scheduleSync(0), prefsHandler: () => scheduleSync(0),
  };
  handle.unsubData = subscribeData((evt) => {
    if (evt.ownerId !== ownerId) return;
    if (evt.entities.includes('*')) { refreshSyncStatus().catch(() => {}); return; }
    pendingCount(ownerId).then((n) => useSyncStore.setState({ pending: n })).catch(() => {});
    scheduleSync(900);
  });
  window.addEventListener('online', handle.onlineHandler);
  window.addEventListener('offline', handle.onlineHandler);
  window.addEventListener('ded:prefs-dirty', handle.prefsHandler);
  engine = handle;
  refreshSyncStatus().then(() => scheduleSync(200)).catch(() => {});
}

export function stopSyncEngine(): void {
  if (!engine) return;
  if (engine.debounceTimer) clearTimeout(engine.debounceTimer);
  clearInterval(engine.pollTimer);
  engine.unsubData();
  window.removeEventListener('online', engine.onlineHandler);
  window.removeEventListener('offline', engine.onlineHandler);
  window.removeEventListener('ded:prefs-dirty', engine.prefsHandler);
  engine = null;
}

export function scheduleSync(delayMs = 800): void {
  const h = engine;
  if (!h) return;
  if (h.debounceTimer) clearTimeout(h.debounceTimer);
  h.debounceTimer = setTimeout(() => { void runSync(); }, delayMs);
}

export async function syncNow(): Promise<void> {
  if (!engine) return;
  if (engine.debounceTimer) { clearTimeout(engine.debounceTimer); engine.debounceTimer = null; }
  await runSync();
}

export async function flushPreferences(): Promise<void> {
  const auth = useAuthStore.getState();
  if (auth.mode !== 'server' || !auth.user) return;
  const dirty = await getSetting<boolean>(auth.user.id, 'prefsDirty');
  if (dirty) {
    await api.account.savePreferences(auth.preferences);
    await setSetting(auth.user.id, 'prefsDirty', false);
  }
  const profileDirty = await getSetting<boolean>(auth.user.id, 'profileDirty');
  if (profileDirty) {
    await api.account.saveProfile(auth.profile);
    await setSetting(auth.user.id, 'profileDirty', false);
  }
}

async function applyRemoteRecord(ownerId: string, rec: SyncRecord): Promise<void> {
  const table = db.table(rec.entity);
  const existing: any = await table.get(rec.id);
  if (existing && existing.ownerId && existing.ownerId !== ownerId) return;
  if (await db.outbox.get(`${ownerId}:${rec.entity}:${rec.id}`)) return;
  if (await db.conflicts.get(`cfl_${rec.entity}_${rec.id}`)) return;
  const data = rec.data as Record<string, any> | null;
  if (rec.deletedAt || !data) {
    if (existing) {
      await table.put({ ...existing, deletedAt: rec.deletedAt ?? nowIso(), serverVersion: rec.version, updatedAt: data?.updatedAt ?? existing.updatedAt });
    } else if (data) {
      await table.put({ ...data, ownerId, serverVersion: rec.version, deletedAt: rec.deletedAt ?? nowIso() });
    }
    return;
  }
  await table.put({ ...data, ownerId, serverVersion: rec.version, deletedAt: null });
}

async function runSync(): Promise<void> {
  const h = engine;
  if (!h || h.running) return;
  const ownerId = h.ownerId;
  const auth = useAuthStore.getState();
  if (auth.user?.id !== ownerId) return;
  if (auth.mode === 'local') {
    await refreshSyncStatus();
    return;
  }
  if (!navigator.onLine) {
    useSyncStore.setState({ state: 'offline', pending: await pendingCount(ownerId), conflicts: await loadConflicts(ownerId) });
    return;
  }
  h.running = true;
  try {
    useSyncStore.setState({ state: 'syncing', error: null });
    await flushPreferences();

    // ---- Push outbox ----
    for (let round = 0; round < 50; round++) {
      const batch = (await db.outbox.where('ownerId').equals(ownerId).toArray()).sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
      if (!batch.length) break;
      const chunk = batch.slice(0, 80);
      const snapshots = new Map<string, { queuedAt: string; item: OutboxItem }>();
      const ops: SyncPushOp[] = [];
      for (const item of chunk) {
        if (item.forced) { /* still posted with force below */ }
        if (item.entity === 'knowledge_documents' && item.op === 'delete') {
          try { await api.knowledge.deleteDocument(item.recordId); } catch (err) { if (!(err instanceof ApiError) || err.status !== 404) { /* let generic push handle */ } }
        }
        let data: Record<string, unknown> | undefined;
        if (item.op === 'upsert') {
          const row: any = await db.table(item.entity).get(item.recordId);
          if (!row || row.ownerId !== ownerId) { await db.outbox.delete(item.id); continue; }
          data = recordToPushData(item.entity, row);
        }
        snapshots.set(item.id, { queuedAt: item.queuedAt, item });
        const op: SyncPushOp = { entity: item.entity, id: item.recordId, op: item.op, baseVersion: item.baseVersion, data, clientUpdatedAt: item.queuedAt };
        if (item.forced) (op as any).force = true;
        ops.push(op);
      }
      if (!ops.length) break;
      const result = await api.sync.push(ops);

      for (const ap of result.applied) {
        const key = `${ownerId}:${ap.entity}:${ap.id}`;
        const snap = snapshots.get(key);
        const table = db.table(ap.entity);
        const row: any = await table.get(ap.id);
        if (row && row.ownerId === ownerId) await table.put({ ...row, serverVersion: ap.version });
        const current = await db.outbox.get(key);
        if (current) {
          if (!snap || current.queuedAt === snap.queuedAt) await db.outbox.delete(key);
          else await db.outbox.put({ ...current, baseVersion: ap.version, forced: false });
        }
      }
      for (const cf of result.conflicts) {
        const key = `${ownerId}:${cf.entity}:${cf.id}`;
        const snap = snapshots.get(key);
        const localRow: any = await db.table(cf.entity).get(cf.id);
        const conflict: ConflictItem = {
          id: `cfl_${cf.entity}_${cf.id}`, ownerId, entity: cf.entity, recordId: cf.id,
          server: cf.server, local: localRow ? recordToPushData(cf.entity, localRow) : null, detectedAt: nowIso(),
        };
        await db.conflicts.put(conflict);
        const current = await db.outbox.get(key);
        if (current && (!snap || current.queuedAt === snap.queuedAt)) await db.outbox.delete(key);
      }
      for (const er of result.errors) {
        const key = `${ownerId}:${er.entity}:${er.id}`;
        const current = await db.outbox.get(key);
        if (current) await db.outbox.put({ ...current, attempts: current.attempts + 1, lastError: er.error });
      }
      if (result.applied.length || result.conflicts.length) emitDataChange(ownerId, ['*']);
      if (result.errors.length && !result.applied.length && !result.conflicts.length) {
        throw new Error(result.errors[0].error || 'The server rejected pending changes');
      }
      if (!result.applied.length && !result.conflicts.length) break;
      // If only errors remain (all other ops applied), stop looping on the same failing op.
      if (result.errors.length && !result.applied.length && !result.conflicts.length) break;
    }

    // ---- Pull remote changes ----
    let cursor = Number((await db.sync_state.get(`${ownerId}:cursor`))?.value ?? 0);
    let pulled = false;
    for (let page = 0; page < 25; page++) {
      const pull = await api.sync.pull(cursor, 300);
      for (const rec of pull.records) await applyRemoteRecord(ownerId, rec);
      if (pull.records.length) pulled = true;
      cursor = pull.cursor;
      await db.sync_state.put({ key: `${ownerId}:cursor`, value: cursor });
      if (!pull.hasMore) break;
    }
    if (pulled) emitDataChange(ownerId, ['*']);

    const syncedAt = nowIso();
    await setSetting(ownerId, 'lastSyncedAt', syncedAt);
    useSyncStore.setState({
      state: 'idle', lastSyncedAt: syncedAt, error: null,
      pending: await pendingCount(ownerId), conflicts: await loadConflicts(ownerId),
    });
  } catch (err: any) {
    if (err instanceof ApiError && err.status === 401) {
      useAuthStore.setState({ status: 'unauthenticated', user: null, error: 'Your session has expired. Please sign in again.' });
    }
    useSyncStore.setState({
      state: err instanceof ApiError && err.code === 'network_error' ? 'offline' : 'error',
      error: err?.message ?? 'Synchronization failed',
      pending: await pendingCount(ownerId), conflicts: await loadConflicts(ownerId),
    });
  } finally {
    h.running = false;
  }
}

// ---------- Conflict resolution ----------
export async function resolveConflict(conflictId: string, choice: 'local' | 'server' | 'both'): Promise<void> {
  const cf = await db.conflicts.get(conflictId);
  if (!cf) return;
  const { ownerId, entity, recordId } = cf;
  const table = db.table(entity);
  const key = `${ownerId}:${entity}:${recordId}`;
  const existing: any = await table.get(recordId);
  const serverData = cf.server.data as Record<string, any> | null;
  const serverTombstone = Boolean(cf.server.deletedAt) || !serverData;

  const queue = async (id: string, op: 'upsert' | 'delete', baseVersion: number, force: boolean) => {
    await db.outbox.put({ id: `${ownerId}:${entity}:${id}`, ownerId, entity, recordId: id, op, baseVersion, forced: force, queuedAt: nowIso(), attempts: 0, lastError: null });
  };

  if (choice === 'local') {
    const local = cf.local;
    if (local) {
      await table.put({ ...local, id: recordId, ownerId, serverVersion: cf.server.version, deletedAt: null });
      await queue(recordId, 'upsert', cf.server.version, true);
    } else {
      if (existing) await table.put({ ...existing, ownerId, serverVersion: cf.server.version, deletedAt: nowIso() });
      await queue(recordId, 'delete', cf.server.version, true);
    }
  } else if (choice === 'server') {
    if (existing) {
      if (serverTombstone) await table.put({ ...existing, ownerId, serverVersion: cf.server.version, deletedAt: cf.server.deletedAt ?? nowIso(), updatedAt: serverData?.updatedAt ?? nowIso() });
      else await table.put({ ...serverData, ownerId, serverVersion: cf.server.version, deletedAt: null });
    } else if (serverData) {
      await table.put({ ...serverData, ownerId, serverVersion: cf.server.version, deletedAt: cf.server.deletedAt ?? null });
    }
    await db.outbox.delete(key);
  } else {
    // keep both: local becomes a new record, server version applied to original
    const local = cf.local;
    if (local) {
      const copyId = newId(ENTITY_ID_PREFIX[entity]);
      const now = nowIso();
      const copy: any = { ...local, id: copyId, createdAt: now, updatedAt: now, deletedAt: null, ownerId, serverVersion: 0 };
      await table.put(copy);
      await queue(copyId, 'upsert', 0, false);
    }
    if (existing) {
      if (serverTombstone) await table.put({ ...existing, ownerId, serverVersion: cf.server.version, deletedAt: cf.server.deletedAt ?? nowIso() });
      else await table.put({ ...serverData, ownerId, serverVersion: cf.server.version, deletedAt: null });
    } else if (serverData) {
      await table.put({ ...serverData, ownerId, serverVersion: cf.server.version, deletedAt: cf.server.deletedAt ?? null });
    }
    await db.outbox.delete(key);
  }
  await db.conflicts.delete(conflictId);
  emitDataChange(ownerId, ['*', entity] as any);
  useSyncStore.setState({ conflicts: await loadConflicts(ownerId), pending: await pendingCount(ownerId) });
  scheduleSync(150);
}

/** Called on logout to clear server cursor for the account so the next login re-pulls cleanly. */
export async function resetSyncCursor(ownerId: string): Promise<void> {
  await db.sync_state.delete(`${ownerId}:cursor`);
}
