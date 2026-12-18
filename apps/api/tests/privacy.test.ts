import { describe, it, expect, afterEach } from 'vitest';
import { createTestApp, h, makeEntry, pushOps, registerUser, type TestCtx } from './helpers.js';
import { checkAccess } from '../src/services/access.js';
import { isAiEligible, isKbEligible } from '@ded/shared';

let ctx: TestCtx;
afterEach(async () => { if (ctx) await ctx.cleanup(); });

describe('privacy and sharing', () => {
  it('enforces share permissions, revoke, comments and restricted confirmation', async () => {
    ctx = await createTestApp();
    const owner = await registerUser(ctx, { name: 'Owner' });
    const viewer = await registerUser(ctx, { name: 'Viewer' });
    await pushOps(ctx, owner.cookie, [
      { entity: 'entries', id: 'ent_private', op: 'upsert', baseVersion: 0, data: makeEntry('ent_private', { title: 'Private', privacy: { aiAccessible: true, kbEligible: false, shareable: false, restricted: false } }) },
      { entity: 'entries', id: 'ent_share', op: 'upsert', baseVersion: 0, data: makeEntry('ent_share', { title: 'Shareable', privacy: { aiAccessible: true, kbEligible: false, shareable: true, restricted: false } }) },
      { entity: 'entries', id: 'ent_restricted', op: 'upsert', baseVersion: 0, data: makeEntry('ent_restricted', { title: 'Restricted', privacy: { aiAccessible: true, kbEligible: false, shareable: true, restricted: true } }) },
    ]);

    // Not shareable -> cannot share
    let res = await ctx.app.inject({ method: 'POST', url: '/api/sharing', headers: h(owner.cookie), payload: { resourceType: 'entry', resourceId: 'ent_private', granteeEmail: viewer.email, permission: 'view' } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('not_shareable');

    // Restricted requires explicit confirmation
    res = await ctx.app.inject({ method: 'POST', url: '/api/sharing', headers: h(owner.cookie), payload: { resourceType: 'entry', resourceId: 'ent_restricted', granteeEmail: viewer.email, permission: 'view' } });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('restricted_confirmation_required');

    // Share with view
    res = await ctx.app.inject({ method: 'POST', url: '/api/sharing', headers: h(owner.cookie), payload: { resourceType: 'entry', resourceId: 'ent_share', granteeEmail: viewer.email, permission: 'view' } });
    expect(res.statusCode).toBe(201);
    const shareId = res.json().share.id;

    let shared = await ctx.app.inject({ method: 'GET', url: '/api/sharing/shared-with-me', headers: h(viewer.cookie) });
    expect(shared.json().items).toHaveLength(1);
    expect(shared.json().items[0].data.title).toBe('Shareable');

    // Viewer can comment? No - view only
    res = await ctx.app.inject({ method: 'POST', url: '/api/sharing/comments/entry/ent_share', headers: h(viewer.cookie), payload: { content: 'Nice' } });
    expect(res.statusCode).toBe(403);

    // Cannot edit with view
    res = await ctx.app.inject({ method: 'PUT', url: '/api/sharing/shared/entry/ent_share', headers: h(viewer.cookie), payload: { title: 'Hijacked' } });
    expect(res.statusCode).toBe(403);

    // Unknown user cannot access private entry directly
    res = await ctx.app.inject({ method: 'GET', url: '/api/sharing/shared/entry/ent_private', headers: h(viewer.cookie) });
    expect(res.statusCode).toBe(403);

    // Grant comment permission -> can comment, cannot edit
    res = await ctx.app.inject({ method: 'POST', url: '/api/sharing', headers: h(owner.cookie), payload: { resourceType: 'entry', resourceId: 'ent_share', granteeEmail: viewer.email, permission: 'comment' } });
    expect(res.statusCode).toBe(200);
    res = await ctx.app.inject({ method: 'POST', url: '/api/sharing/comments/entry/ent_share', headers: h(viewer.cookie), payload: { content: 'Nice work' } });
    expect(res.statusCode).toBe(201);

    // Grant edit -> can edit, owner's record updates with a new version
    await ctx.app.inject({ method: 'POST', url: '/api/sharing', headers: h(owner.cookie), payload: { resourceType: 'entry', resourceId: 'ent_share', granteeEmail: viewer.email, permission: 'edit' } });
    res = await ctx.app.inject({ method: 'PUT', url: '/api/sharing/shared/entry/ent_share', headers: h(viewer.cookie), payload: { title: 'Edited by viewer' } });
    expect(res.statusCode).toBe(200);
    const ownerView = await ctx.app.inject({ method: 'GET', url: '/api/sharing/shared/entry/ent_share', headers: h(owner.cookie) });
    expect(ownerView.json().resourceId).toBe('ent_share');
    expect(ownerView.json().permission).toBe('owner');
    expect(ownerView.json().data.title).toBe('Edited by viewer');

    // Owner history contains grants and revoke
    res = await ctx.app.inject({ method: 'DELETE', url: `/api/sharing/${shareId}`, headers: h(owner.cookie) });
    expect(res.statusCode).toBe(200);
    const hist = await ctx.app.inject({ method: 'GET', url: '/api/sharing/resource/entry/ent_share', headers: h(owner.cookie) });
    expect(hist.json().shares).toHaveLength(0);
    expect(hist.json().history.some((x: any) => x.action === 'revoked')).toBe(true);

    // After revoke, viewer loses access
    res = await ctx.app.inject({ method: 'GET', url: '/api/sharing/shared/entry/ent_share', headers: h(viewer.cookie) });
    expect(res.statusCode).toBe(403);
    shared = await ctx.app.inject({ method: 'GET', url: '/api/sharing/shared-with-me', headers: h(viewer.cookie) });
    expect(shared.json().items).toHaveLength(0);
  });

  it('re-checks privacy flags when shareable is later disabled', async () => {
    ctx = await createTestApp();
    const owner = await registerUser(ctx);
    const viewer = await registerUser(ctx);
    await pushOps(ctx, owner.cookie, [{ entity: 'entries', id: 'ent_s', op: 'upsert', baseVersion: 0, data: makeEntry('ent_s', { privacy: { aiAccessible: true, kbEligible: false, shareable: true, restricted: false } }) }]);
    await ctx.app.inject({ method: 'POST', url: '/api/sharing', headers: h(owner.cookie), payload: { resourceType: 'entry', resourceId: 'ent_s', granteeEmail: viewer.email, permission: 'view' } });
    expect(checkAccess(ctx.db, viewer.user.id, 'entry', 'ent_s', 'view')).not.toBeNull();
    // Owner turns shareable off
    await pushOps(ctx, owner.cookie, [{ entity: 'entries', id: 'ent_s', op: 'upsert', baseVersion: 1, data: makeEntry('ent_s', { privacy: { aiAccessible: true, kbEligible: false, shareable: false, restricted: false } }) }]);
    expect(checkAccess(ctx.db, viewer.user.id, 'entry', 'ent_s', 'view')).toBeNull();
  });

  it('privacy predicate excludes restricted content from AI and KB', () => {
    expect(isAiEligible({ aiAccessible: true, kbEligible: true, shareable: false, restricted: true }, true)).toBe(false);
    expect(isAiEligible({ aiAccessible: true, kbEligible: true, shareable: false, restricted: false }, false)).toBe(false);
    expect(isAiEligible({ aiAccessible: false, kbEligible: false, shareable: false, restricted: false }, true)).toBe(false);
    expect(isAiEligible({ aiAccessible: true, kbEligible: false, shareable: false, restricted: false }, true)).toBe(true);
    expect(isKbEligible({ aiAccessible: true, kbEligible: true, shareable: false, restricted: false })).toBe(true);
    expect(isKbEligible({ aiAccessible: true, kbEligible: true, shareable: false, restricted: true })).toBe(false);
  });
});
