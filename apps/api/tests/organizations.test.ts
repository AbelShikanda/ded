import { describe, it, expect, afterEach } from 'vitest';
import { createTestApp, h, makeEntry, pushOps, registerUser, type TestCtx } from './helpers.js';
import { checkAccess, checkOrganizationAccess, isPersonalRecordOwner } from '../src/services/access.js';

let ctx: TestCtx;
afterEach(async () => { if (ctx) await ctx.cleanup(); });

function seedOrganization(testCtx: TestCtx, ownerId: string, memberId: string, overrides: { memberStatus?: string; orgStatus?: string } = {}) {
  const now = new Date().toISOString();
  testCtx.db.prepare(`INSERT INTO organizations (id, name, slug, owner_user_id, status, metadata, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, '{}', ?, ?)`).run('org_test', 'Test Organization', 'test-organization', ownerId, overrides.orgStatus ?? 'active', now, now);
  testCtx.db.prepare(`INSERT INTO organization_members (id, organization_id, user_id, role, status, joined_at, created_at, updated_at)
    VALUES (?, ?, ?, 'owner', ?, ?, ?, ?)`).run('mem_owner', 'org_test', ownerId, 'active', now, now, now);
  testCtx.db.prepare(`INSERT INTO organization_members (id, organization_id, user_id, role, status, joined_at, created_at, updated_at)
    VALUES (?, ?, ?, 'member', ?, ?, ?, ?)`).run('mem_member', 'org_test', memberId, overrides.memberStatus ?? 'active', now, now, now);
}

describe('organization tenancy', () => {
  it('creates organization, subscription and usage tables without changing personal entity ownership', async () => {
    ctx = await createTestApp();
    const tables = ctx.db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all().map((r: any) => r.name);
    for (const table of ['organizations', 'organization_members', 'organization_invitations', 'plans', 'subscriptions', 'usage_counters']) {
      expect(tables).toContain(table);
    }
    const entryColumns = ctx.db.prepare(`PRAGMA table_info(diary_entries)`).all().map((r: any) => r.name);
    expect(entryColumns).toContain('user_id');
    expect(entryColumns).not.toContain('organization_id');
    const applied = ctx.db.prepare(`SELECT id FROM schema_migrations WHERE id = '003_organizations'`).get();
    expect(applied).toBeTruthy();
  });

  it('resolves organization roles independently from personal access', async () => {
    ctx = await createTestApp();
    const owner = await registerUser(ctx, { name: 'Org Owner' });
    const member = await registerUser(ctx, { name: 'Org Member' });
    const outsider = await registerUser(ctx, { name: 'Outsider' });
    seedOrganization(ctx, owner.user.id, member.user.id);

    expect(checkOrganizationAccess(ctx.db, owner.user.id, 'org_test')).toMatchObject({ role: 'owner', organizationId: 'org_test' });
    expect(checkOrganizationAccess(ctx.db, member.user.id, 'org_test', 'member')).toMatchObject({ role: 'member' });
    expect(checkOrganizationAccess(ctx.db, member.user.id, 'org_test', 'admin')).toBeNull();
    expect(checkOrganizationAccess(ctx.db, outsider.user.id, 'org_test')).toBeNull();

    ctx.db.prepare(`UPDATE organization_members SET status = 'suspended' WHERE id = 'mem_member'`).run();
    expect(checkOrganizationAccess(ctx.db, member.user.id, 'org_test')).toBeNull();
    ctx.db.prepare(`UPDATE organization_members SET status = 'active' WHERE id = 'mem_member'`).run();
    ctx.db.prepare(`UPDATE organizations SET status = 'suspended' WHERE id = 'org_test'`).run();
    expect(checkOrganizationAccess(ctx.db, member.user.id, 'org_test')).toBeNull();
  });

  it('never lets organization membership grant access to a personal diary record', async () => {
    ctx = await createTestApp();
    const owner = await registerUser(ctx, { name: 'Diary Owner' });
    const member = await registerUser(ctx, { name: 'Org Member' });
    seedOrganization(ctx, owner.user.id, member.user.id);

    await pushOps(ctx, owner.cookie, [{
      entity: 'entries', id: 'ent_org_private', op: 'upsert', baseVersion: 0,
      data: makeEntry('ent_org_private', {
        title: 'Personal only',
        privacy: { aiAccessible: true, kbEligible: false, shareable: true, restricted: false },
      }),
    }]);

    const row = ctx.db.prepare('SELECT * FROM diary_entries WHERE id = ?').get('ent_org_private') as any;
    expect(isPersonalRecordOwner(row, owner.user.id)).toBe(true);
    expect(isPersonalRecordOwner(row, member.user.id)).toBe(false);
    expect(checkAccess(ctx.db, member.user.id, 'entry', 'ent_org_private', 'view')).toBeNull();

    let res = await ctx.app.inject({ method: 'GET', url: '/api/sharing/shared/entry/ent_org_private', headers: h(member.cookie) });
    expect(res.statusCode).toBe(403);

    res = await ctx.app.inject({ method: 'GET', url: '/api/sync/pull?cursor=0', headers: h(member.cookie) });
    expect(res.statusCode).toBe(200);
    expect(res.json().records.some((r: any) => r.id === 'ent_org_private')).toBe(false);

    // Only an explicit, revocable share crosses the personal boundary.
    res = await ctx.app.inject({
      method: 'POST', url: '/api/sharing', headers: h(owner.cookie),
      payload: { resourceType: 'entry', resourceId: 'ent_org_private', granteeEmail: member.email, permission: 'view' },
    });
    expect(res.statusCode).toBe(201);
    expect(checkAccess(ctx.db, member.user.id, 'entry', 'ent_org_private', 'view')).toMatchObject({ ownerId: owner.user.id, role: 'view' });

    // Personal ownership remains with the diary owner, not the organization or grantee.
    expect(row.user_id).toBe(owner.user.id);
  });

  it('enforces single-owner subscriptions and per-owner usage periods', async () => {
    ctx = await createTestApp();
    const owner = await registerUser(ctx);
    const member = await registerUser(ctx);
    seedOrganization(ctx, owner.user.id, member.user.id);
    const now = new Date().toISOString();
    ctx.db.prepare(`INSERT INTO plans (id, code, name, description, price_cents, currency, billing_interval, features, active, created_at, updated_at)
      VALUES ('plan_test', 'test', 'Test plan', '', 0, 'USD', 'month', '[]', 1, ?, ?)`).run(now, now);

    expect(() => ctx.db.prepare(`INSERT INTO subscriptions (id, plan_id, user_id, organization_id, status, provider, created_at, updated_at)
      VALUES ('sub_both', 'plan_test', ?, 'org_test', 'active', '', ?, ?)`).run(owner.user.id, now, now)).toThrow();
    ctx.db.prepare(`INSERT INTO subscriptions (id, plan_id, user_id, status, provider, created_at, updated_at)
      VALUES ('sub_user', 'plan_test', ?, 'active', '', ?, ?)`).run(owner.user.id, now, now);
    expect(() => ctx.db.prepare(`INSERT INTO subscriptions (id, plan_id, user_id, status, provider, created_at, updated_at)
      VALUES ('sub_user_2', 'plan_test', ?, 'active', '', ?, ?)`).run(owner.user.id, now, now)).toThrow();

    ctx.db.prepare(`INSERT INTO usage_counters (id, user_id, metric, period_start, period_end, used, created_at, updated_at)
      VALUES ('use_1', ?, 'ai_tokens', '2026-12-01', '2027-01-01', 10, ?, ?)`).run(owner.user.id, now, now);
    expect(() => ctx.db.prepare(`INSERT INTO usage_counters (id, user_id, metric, period_start, period_end, used, created_at, updated_at)
      VALUES ('use_2', ?, 'ai_tokens', '2026-12-01', '2027-01-01', 20, ?, ?)`).run(owner.user.id, now, now)).toThrow();
  });
});
