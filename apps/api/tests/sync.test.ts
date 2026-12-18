import { describe, it, expect, afterEach } from 'vitest';
import { createTestApp, h, makeEntry, makeTask, pushOps, registerUser, type TestCtx } from './helpers.js';

let ctx: TestCtx;
afterEach(async () => { if (ctx) await ctx.cleanup(); });

describe('sync engine', () => {
  it('pushes, pulls and scopes records per user', async () => {
    ctx = await createTestApp();
    const a = await registerUser(ctx);
    const b = await registerUser(ctx);
    const entry = makeEntry('ent_1');
    const res = await pushOps(ctx, a.cookie, [{ entity: 'entries', id: 'ent_1', op: 'upsert', baseVersion: 0, data: entry }]);
    expect(res.applied).toHaveLength(1);
    expect(res.applied[0].version).toBe(1);
    expect(res.cursor).toBeGreaterThan(0);

    const pullA = await ctx.app.inject({ method: 'GET', url: '/api/sync/pull?cursor=0', headers: h(a.cookie) });
    expect(pullA.json().records).toHaveLength(1);
    expect(pullA.json().records[0].data.title).toBe('Entry title');
    const pullB = await ctx.app.inject({ method: 'GET', url: '/api/sync/pull?cursor=0', headers: h(b.cookie) });
    expect(pullB.json().records).toHaveLength(0);

    // B cannot overwrite A's record by id
    const hijack = await pushOps(ctx, b.cookie, [{ entity: 'entries', id: 'ent_1', op: 'upsert', baseVersion: 0, data: makeEntry('ent_1', { title: 'Hacked' }) }]);
    expect(hijack.applied).toHaveLength(0);
    expect(hijack.errors).toHaveLength(1);
    const pullA2 = await ctx.app.inject({ method: 'GET', url: '/api/sync/pull?cursor=0', headers: h(a.cookie) });
    expect(pullA2.json().records[0].data.title).toBe('Entry title');
  });

  it('detects conflicts and supports force resolution and idempotency', async () => {
    ctx = await createTestApp();
    const u = await registerUser(ctx);
    await pushOps(ctx, u.cookie, [{ entity: 'entries', id: 'ent_c', op: 'upsert', baseVersion: 0, data: makeEntry('ent_c', { title: 'V1' }) }]);
    // Simulate another device updating => version 2
    const r2 = await pushOps(ctx, u.cookie, [{ entity: 'entries', id: 'ent_c', op: 'upsert', baseVersion: 1, data: makeEntry('ent_c', { title: 'V2 server' }) }]);
    expect(r2.applied[0].version).toBe(2);

    // Stale device pushes different content => conflict
    const conflict = await pushOps(ctx, u.cookie, [{ entity: 'entries', id: 'ent_c', op: 'upsert', baseVersion: 1, data: makeEntry('ent_c', { title: 'V2 local' }) }]);
    expect(conflict.applied).toHaveLength(0);
    expect(conflict.conflicts).toHaveLength(1);
    expect(conflict.conflicts[0].server.data.title).toBe('V2 server');
    expect(conflict.conflicts[0].client.title).toBe('V2 local');

    // Same content with stale baseVersion is treated as applied (idempotent)
    const idem = await pushOps(ctx, u.cookie, [{ entity: 'entries', id: 'ent_c', op: 'upsert', baseVersion: 1, data: makeEntry('ent_c', { title: 'V2 server' }) }]);
    expect(idem.applied).toHaveLength(1);
    expect(idem.applied[0].version).toBe(2);

    // Force resolution wins
    const forced = await pushOps(ctx, u.cookie, [{ entity: 'entries', id: 'ent_c', op: 'upsert', baseVersion: 1, force: true, data: makeEntry('ent_c', { title: 'V2 local' }) }]);
    expect(forced.applied[0].version).toBe(3);
    const pull = await ctx.app.inject({ method: 'GET', url: '/api/sync/pull?cursor=0', headers: h(u.cookie) });
    expect(pull.json().records[0].data.title).toBe('V2 local');
  });

  it('propagates tombstones and paginates pulls', async () => {
    ctx = await createTestApp();
    const u = await registerUser(ctx);
    const ops = Array.from({ length: 6 }, (_, i) => ({ entity: 'tasks', id: `tsk_${i}`, op: 'upsert', baseVersion: 0, data: makeTask(`tsk_${i}`, { title: `Task ${i}` }) }));
    const pushed = await pushOps(ctx, u.cookie, ops);
    expect(pushed.applied).toHaveLength(6);
    const del = await pushOps(ctx, u.cookie, [{ entity: 'tasks', id: 'tsk_1', op: 'delete', baseVersion: 1 }]);
    expect(del.applied).toHaveLength(1);
    expect(del.applied[0].version).toBe(2);

    let cursor = 0;
    let all: any[] = [];
    let hasMore = true;
    let pages = 0;
    while (hasMore && pages < 10) {
      const pull = await ctx.app.inject({ method: 'GET', url: `/api/sync/pull?cursor=${cursor}&limit=2`, headers: h(u.cookie) });
      const body = pull.json();
      all = all.concat(body.records);
      cursor = body.cursor;
      hasMore = body.hasMore;
      pages += 1;
    }
    expect(all).toHaveLength(6);
    const tomb = all.find((r) => r.id === 'tsk_1');
    expect(tomb.deletedAt).toBeTruthy();
    expect(new Set(all.map((r) => r.seq)).size).toBe(6);
  });

  it('validates payloads and rejects unknown entities', async () => {
    ctx = await createTestApp();
    const u = await registerUser(ctx);
    const res = await pushOps(ctx, u.cookie, [
      { entity: 'tasks', id: 'bad', op: 'upsert', baseVersion: 0, data: { id: 'bad' } },
    ]);
    expect(res.errors).toHaveLength(1);
    expect(res.applied).toHaveLength(0);
    const unknown = await ctx.app.inject({ method: 'POST', url: '/api/sync/push', headers: h(u.cookie), payload: { ops: [{ entity: 'not_real', id: 'x', op: 'upsert', baseVersion: 0, data: {} }] } });
    expect(unknown.statusCode).toBe(400);
  });
});
