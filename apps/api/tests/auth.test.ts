import { describe, it, expect, afterEach } from 'vitest';
import { createTestApp, getCookie, h, registerUser, type TestCtx } from './helpers.js';

let ctx: TestCtx;
afterEach(async () => { if (ctx) await ctx.cleanup(); });

describe('authentication', () => {
  it('registers, reads session, and rejects duplicate email', async () => {
    ctx = await createTestApp();
    const u = await registerUser(ctx, { email: 'exec@example.com' });
    expect(u.user.email).toBe('exec@example.com');
    expect(u.user.emailVerified).toBe(false);
    const me = await ctx.app.inject({ method: 'GET', url: '/api/auth/me', headers: h(u.cookie) });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.email).toBe('exec@example.com');
    expect(me.json().preferences.theme).toBe('midnight');

    const dup = await ctx.app.inject({ method: 'POST', url: '/api/auth/register', headers: h(), payload: { name: 'X', email: 'exec@example.com', password: 'StrongPass123!' } });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.code).toBe('email_in_use');
  });

  it('requires CSRF header on mutating requests', async () => {
    ctx = await createTestApp();
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/register', payload: { name: 'X', email: 'x@example.com', password: 'StrongPass123!' } });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('csrf_failed');
  });

  it('rejects weak passwords and invalid credentials', async () => {
    ctx = await createTestApp();
    const weak = await ctx.app.inject({ method: 'POST', url: '/api/auth/register', headers: h(), payload: { name: 'X', email: 'weak@example.com', password: 'short' } });
    expect(weak.statusCode).toBe(400);
    const u = await registerUser(ctx);
    const bad = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', headers: h(), payload: { email: u.email, password: 'WrongPass123!' } });
    expect(bad.statusCode).toBe(401);
    const good = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', headers: h(), payload: { email: u.email, password: u.password } });
    expect(good.statusCode).toBe(200);
    const logout = await ctx.app.inject({ method: 'POST', url: '/api/auth/logout', headers: h(u.cookie) });
    expect(logout.statusCode).toBe(200);
    const me = await ctx.app.inject({ method: 'GET', url: '/api/auth/me', headers: h(u.cookie) });
    expect(me.statusCode).toBe(401);
  });

  it('verifies email and supports password reset', async () => {
    ctx = await createTestApp();
    const u = await registerUser(ctx);
    const verify = await ctx.app.inject({ method: 'POST', url: '/api/auth/verify-email', headers: h(), payload: { token: u.devVerifyToken } });
    expect(verify.statusCode).toBe(200);
    const me1 = await ctx.app.inject({ method: 'GET', url: '/api/auth/me', headers: h(u.cookie) });
    expect(me1.json().user.emailVerified).toBe(true);

    const forgot = await ctx.app.inject({ method: 'POST', url: '/api/auth/forgot-password', headers: h(), payload: { email: u.email } });
    expect(forgot.statusCode).toBe(200);
    const token = forgot.json().devResetToken;
    expect(token).toBeTruthy();
    const reset = await ctx.app.inject({ method: 'POST', url: '/api/auth/reset-password', headers: h(), payload: { token, password: 'BrandNewPass456!' } });
    expect(reset.statusCode).toBe(200);
    // old session revoked
    const meOld = await ctx.app.inject({ method: 'GET', url: '/api/auth/me', headers: h(u.cookie) });
    expect(meOld.statusCode).toBe(401);
    const login = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', headers: h(), payload: { email: u.email, password: 'BrandNewPass456!' } });
    expect(login.statusCode).toBe(200);
    const reuse = await ctx.app.inject({ method: 'POST', url: '/api/auth/reset-password', headers: h(), payload: { token, password: 'AnotherPass789!' } });
    expect(reuse.statusCode).toBe(400);
  });

  it('manages PIN set, verify, change, remove', async () => {
    ctx = await createTestApp();
    const u = await registerUser(ctx);
    let res = await ctx.app.inject({ method: 'POST', url: '/api/auth/pin', headers: h(u.cookie), payload: { pin: '1234' } });
    expect(res.statusCode).toBe(200);
    res = await ctx.app.inject({ method: 'POST', url: '/api/auth/pin/verify', headers: h(u.cookie), payload: { pin: '1234' } });
    expect(res.json().valid).toBe(true);
    res = await ctx.app.inject({ method: 'POST', url: '/api/auth/pin/verify', headers: h(u.cookie), payload: { pin: '9999' } });
    expect(res.statusCode).toBe(401);
    res = await ctx.app.inject({ method: 'POST', url: '/api/auth/pin', headers: h(u.cookie), payload: { pin: 'abc' } });
    expect(res.statusCode).toBe(400);
    res = await ctx.app.inject({ method: 'PUT', url: '/api/auth/pin', headers: h(u.cookie), payload: { currentPin: '1234', newPin: '654321' } });
    expect(res.statusCode).toBe(200);
    res = await ctx.app.inject({ method: 'DELETE', url: '/api/auth/pin', headers: h(u.cookie), payload: { password: u.password } });
    expect(res.statusCode).toBe(200);
    res = await ctx.app.inject({ method: 'GET', url: '/api/auth/me', headers: h(u.cookie) });
    expect(res.json().user.hasPin).toBe(false);
  });

  it('enables MFA, requires challenge at login, accepts TOTP and recovery codes', async () => {
    ctx = await createTestApp();
    const u = await registerUser(ctx);
    const setup = await ctx.app.inject({ method: 'POST', url: '/api/auth/mfa/setup', headers: h(u.cookie) });
    expect(setup.statusCode).toBe(200);
    const { secret, otpauthUri } = setup.json();
    expect(otpauthUri).toContain('otpauth://totp/');
    // Generate a valid code using the API's own TOTP implementation
    const { totpCode } = await import('../src/lib/crypto.js');
    const code = totpCode(secret);
    const enable = await ctx.app.inject({ method: 'POST', url: '/api/auth/mfa/enable', headers: h(u.cookie), payload: { code } });
    expect(enable.statusCode).toBe(200);
    expect(enable.json().recoveryCodes.length).toBe(8);

    const login = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', headers: h(), payload: { email: u.email, password: u.password } });
    expect(login.statusCode).toBe(200);
    expect(login.json().mfaRequired).toBe(true);
    expect(getCookie(login)).toBe('');
    const challenge = login.json().challenge;
    const badMfa = await ctx.app.inject({ method: 'POST', url: '/api/auth/login/mfa', headers: h(), payload: { challenge, code: '000000' } });
    expect(badMfa.statusCode).toBe(401);
    const goodMfa = await ctx.app.inject({ method: 'POST', url: '/api/auth/login/mfa', headers: h(), payload: { challenge, code: totpCode(secret) } });
    expect(goodMfa.statusCode).toBe(200);
    expect(getCookie(goodMfa)).toContain('ded_session=');

    // recovery code login
    const login2 = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', headers: h(), payload: { email: u.email, password: u.password } });
    const recovery = enable.json().recoveryCodes[0];
    const recLogin = await ctx.app.inject({ method: 'POST', url: '/api/auth/login/mfa', headers: h(), payload: { challenge: login2.json().challenge, code: recovery } });
    expect(recLogin.statusCode).toBe(200);
    const replay = await ctx.app.inject({ method: 'POST', url: '/api/auth/login/mfa', headers: h(), payload: { challenge: login2.json().challenge, code: recovery } });
    expect(replay.statusCode).toBe(401);
  });

  it('changes password, keeps the current session and revokes other sessions', async () => {
    ctx = await createTestApp();
    const u = await registerUser(ctx);
    const login2 = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', headers: h(), payload: { email: u.email, password: u.password, deviceName: 'Tablet' } });
    const cookie2 = getCookie(login2);
    expect(cookie2).toContain('ded_session=');
    const changed = await ctx.app.inject({
      method: 'POST', url: '/api/auth/change-password', headers: h(u.cookie),
      payload: { currentPassword: u.password, newPassword: 'ChangedPass456!' },
    });
    expect(changed.statusCode).toBe(200);
    const current = await ctx.app.inject({ method: 'GET', url: '/api/auth/me', headers: h(u.cookie) });
    expect(current.statusCode).toBe(200);
    const other = await ctx.app.inject({ method: 'GET', url: '/api/auth/me', headers: h(cookie2) });
    expect(other.statusCode).toBe(401);
    const oldPassword = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', headers: h(), payload: { email: u.email, password: u.password } });
    expect(oldPassword.statusCode).toBe(401);
    const newPassword = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', headers: h(), payload: { email: u.email, password: 'ChangedPass456!' } });
    expect(newPassword.statusCode).toBe(200);
  });

  it('logs out every session and marks API responses no-store', async () => {
    ctx = await createTestApp();
    const u = await registerUser(ctx);
    const login2 = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', headers: h(), payload: { email: u.email, password: u.password } });
    const cookie2 = getCookie(login2);
    const all = await ctx.app.inject({ method: 'POST', url: '/api/auth/logout-all', headers: h(u.cookie) });
    expect(all.statusCode).toBe(200);
    expect(all.headers['cache-control']).toBe('no-store');
    expect(all.headers['x-content-type-options']).toBe('nosniff');
    expect(all.headers['x-frame-options']).toBe('DENY');
    const first = await ctx.app.inject({ method: 'GET', url: '/api/auth/me', headers: h(u.cookie) });
    const second = await ctx.app.inject({ method: 'GET', url: '/api/auth/me', headers: h(cookie2) });
    expect(first.statusCode).toBe(401);
    expect(second.statusCode).toBe(401);
  });

  it('lists and revokes devices; logs security events', async () => {
    ctx = await createTestApp();
    const u = await registerUser(ctx);
    const login2 = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', headers: h(), payload: { email: u.email, password: u.password, deviceName: 'Phone' } });
    const cookie2 = getCookie(login2);
    const list = await ctx.app.inject({ method: 'GET', url: '/api/auth/sessions', headers: h(u.cookie) });
    const sessions = list.json().sessions;
    expect(sessions.length).toBe(2);
    const other = sessions.find((s: any) => !s.current);
    expect(other.deviceName).toBe('Phone');
    const revoke = await ctx.app.inject({ method: 'DELETE', url: `/api/auth/sessions/${other.id}`, headers: h(u.cookie) });
    expect(revoke.statusCode).toBe(200);
    const me2 = await ctx.app.inject({ method: 'GET', url: '/api/auth/me', headers: h(cookie2) });
    expect(me2.statusCode).toBe(401);
    const events = await ctx.app.inject({ method: 'GET', url: '/api/auth/security-events', headers: h(u.cookie) });
    expect(events.json().events.some((e: any) => e.type === 'device_revoked')).toBe(true);
  });
});
