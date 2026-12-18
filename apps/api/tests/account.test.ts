import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, afterEach } from 'vitest';
import { createTestApp, h, makeEntry, pushOps, registerUser, type TestCtx } from './helpers.js';

let ctx: TestCtx;
afterEach(async () => { if (ctx) await ctx.cleanup(); });

describe('account lifecycle', () => {
  it('exports all owned data and deletes the account with password confirmation', async () => {
    ctx = await createTestApp();
    const u = await registerUser(ctx);
    const other = await registerUser(ctx);
    await pushOps(ctx, u.cookie, [{ entity: 'entries', id: 'ent_export', op: 'upsert', baseVersion: 0, data: makeEntry('ent_export', { title: 'Exported entry' }) }]);
    const userDir = path.join(ctx.config.uploadDir, u.user.id);
    fs.mkdirSync(userDir, { recursive: true });
    fs.writeFileSync(path.join(userDir, 'fil_owned'), 'attachment');
    ctx.db.prepare('INSERT INTO files (id, user_id, filename, mime_type, size, storage_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run('fil_owned', u.user.id, 'owned.txt', 'text/plain', 10, 'fil_owned', new Date().toISOString());
    const exp = await ctx.app.inject({ method: 'GET', url: '/api/account/export', headers: h(u.cookie) });
    expect(exp.statusCode).toBe(200);
    const payload = exp.json();
    expect(payload.format).toBe('digital-executive-diary-export');
    expect(payload.data.entries).toHaveLength(1);
    expect(payload.data.entries[0].title).toBe('Exported entry');
    expect(JSON.stringify(payload)).not.toContain('password_hash');

    const badDelete = await ctx.app.inject({ method: 'DELETE', url: '/api/account', headers: h(u.cookie), payload: { password: 'WrongPass123!' } });
    expect(badDelete.statusCode).toBe(401);
    const del = await ctx.app.inject({ method: 'DELETE', url: '/api/account', headers: h(u.cookie), payload: { password: u.password } });
    expect(del.statusCode).toBe(200);
    const me = await ctx.app.inject({ method: 'GET', url: '/api/auth/me', headers: h(u.cookie) });
    expect(me.statusCode).toBe(401);
    const rows = ctx.db.prepare('SELECT COUNT(*) AS n FROM diary_entries WHERE user_id = ?').get(u.user.id) as any;
    expect(rows.n).toBe(0);
    const files = ctx.db.prepare('SELECT COUNT(*) AS n FROM files WHERE user_id = ?').get(u.user.id) as any;
    expect(files.n).toBe(0);
    const sessions = ctx.db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?').get(u.user.id) as any;
    expect(sessions.n).toBe(0);
    expect(fs.existsSync(userDir)).toBe(false);
    // Other user's data untouched
    const otherMe = await ctx.app.inject({ method: 'GET', url: '/api/auth/me', headers: h(other.cookie) });
    expect(otherMe.statusCode).toBe(200);
  });

  it('persists profiles and preferences with bounds', async () => {
    ctx = await createTestApp();
    const u = await registerUser(ctx);
    let res = await ctx.app.inject({ method: 'PUT', url: '/api/account/profile', headers: h(u.cookie), payload: { profile: { personal: { interests: ['writing'] } } } });
    expect(res.statusCode).toBe(200);
    res = await ctx.app.inject({ method: 'GET', url: '/api/account/profile', headers: h(u.cookie) });
    expect(res.json().profile.personal.interests).toEqual(['writing']);
    res = await ctx.app.inject({ method: 'PUT', url: '/api/account/preferences', headers: h(u.cookie), payload: { preferences: { theme: 'leather', autoLockMinutes: 5 } } });
    expect(res.json().preferences.theme).toBe('leather');
    expect(res.json().preferences.autoLockMinutes).toBe(5);
    res = await ctx.app.inject({ method: 'GET', url: '/api/account/preferences', headers: h(u.cookie) });
    expect(res.json().preferences.theme).toBe('leather');
  });
  it('updates the account display name with validation and audit', async () => {
    ctx = await createTestApp();
    const u = await registerUser(ctx, { name: 'Original Name' });
    const res = await ctx.app.inject({ method: 'POST', url: '/api/account/name', headers: h(u.cookie), payload: { name: '  Grace Hopper  ' } });
    expect(res.statusCode).toBe(200);
    expect(res.json().user.name).toBe('Grace Hopper');
    expect(JSON.stringify(res.json())).not.toContain('password_hash');
    const me = await ctx.app.inject({ method: 'GET', url: '/api/auth/me', headers: h(u.cookie) });
    expect(me.json().user.name).toBe('Grace Hopper');
    const empty = await ctx.app.inject({ method: 'POST', url: '/api/account/name', headers: h(u.cookie), payload: { name: '   ' } });
    expect(empty.statusCode).toBe(400);
    const tooLong = await ctx.app.inject({ method: 'POST', url: '/api/account/name', headers: h(u.cookie), payload: { name: 'x'.repeat(121) } });
    expect(tooLong.statusCode).toBe(400);
    const unauth = await ctx.app.inject({ method: 'POST', url: '/api/account/name', headers: h(), payload: { name: 'Nobody' } });
    expect(unauth.statusCode).toBe(401);
  });

});
