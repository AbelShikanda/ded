import { describe, it, expect, afterEach } from 'vitest';
import { createTestApp, h, makeEntry, pushOps, registerUser, type TestCtx } from './helpers.js';

let ctx: TestCtx;
afterEach(async () => { if (ctx) await ctx.cleanup(); });

const shareable = { aiAccessible: true, kbEligible: false, shareable: true, restricted: false };

describe('sharing lifecycle', () => {
  it('lists grants by me with grantee details and removes revoked shares', async () => {
    ctx = await createTestApp();
    const owner = await registerUser(ctx, { name: 'Owner User' });
    const grantee = await registerUser(ctx, { name: 'Grantee User' });
    const bystander = await registerUser(ctx, { name: 'Bystander' });
    await pushOps(ctx, owner.cookie, [
      { entity: 'entries', id: 'ent_shared', op: 'upsert', baseVersion: 0, data: makeEntry('ent_shared', { title: 'Board brief', privacy: shareable }) },
      { entity: 'entries', id: 'ent_private', op: 'upsert', baseVersion: 0, data: makeEntry('ent_private', { title: 'Private note', privacy: { aiAccessible: true, kbEligible: false, shareable: false, restricted: false } }) },
    ]);

    const empty = await ctx.app.inject({ method: 'GET', url: '/api/sharing/granted-by-me', headers: h(owner.cookie) });
    expect(empty.statusCode).toBe(200);
    expect(empty.json().items).toEqual([]);

    const denied = await ctx.app.inject({ method: 'POST', url: '/api/sharing', headers: h(owner.cookie), payload: { resourceType: 'entry', resourceId: 'ent_private', granteeEmail: grantee.email, permission: 'view' } });
    expect(denied.statusCode).toBe(400);
    expect(denied.json().error.code).toBe('not_shareable');

    const created = await ctx.app.inject({ method: 'POST', url: '/api/sharing', headers: h(owner.cookie), payload: { resourceType: 'entry', resourceId: 'ent_shared', granteeEmail: grantee.email, permission: 'comment' } });
    expect(created.statusCode).toBe(201);
    const shareId = created.json().share.id;

    const list = await ctx.app.inject({ method: 'GET', url: '/api/sharing/granted-by-me', headers: h(owner.cookie) });
    expect(list.statusCode).toBe(200);
    expect(list.json().items).toHaveLength(1);
    expect(list.json().items[0]).toMatchObject({
      shareId,
      resourceType: 'entry',
      resourceId: 'ent_shared',
      permission: 'comment',
      title: 'Board brief',
      shareable: true,
      grantee: { id: grantee.user.id, name: 'Grantee User', email: grantee.email },
    });

    // Another user's grant list is isolated
    const other = await ctx.app.inject({ method: 'GET', url: '/api/sharing/granted-by-me', headers: h(bystander.cookie) });
    expect(other.json().items).toEqual([]);

    const revoke = await ctx.app.inject({ method: 'DELETE', url: `/api/sharing/${shareId}`, headers: h(owner.cookie) });
    expect(revoke.statusCode).toBe(200);
    const afterRevoke = await ctx.app.inject({ method: 'GET', url: '/api/sharing/granted-by-me', headers: h(owner.cookie) });
    expect(afterRevoke.json().items).toEqual([]);

    const unauth = await ctx.app.inject({ method: 'GET', url: '/api/sharing/granted-by-me' });
    expect(unauth.statusCode).toBe(401);
  });
});
