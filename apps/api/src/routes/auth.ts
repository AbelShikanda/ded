import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { mergePreferences } from '@ded/shared';
import type { AppContext } from '../context.js';
import { parseBody, emailSchema, passwordSchema, pinSchema } from '../lib/validate.js';
import { badRequest, conflict, forbidden, HttpError, notFound, unauthorized } from '../lib/errors.js';
import {
  clearSessionCookie, getAuth, getSessionByToken, requireAuth, setSessionCookie, SESSION_COOKIE, audit,
} from '../lib/http.js';
import {
  assertPasswordStrength, consumeEmailToken, createEmailToken, createSession, createUser,
  getUser, hashPassword, publicUser, recordFailedLogin, sessionInfo, signMfaChallenge, verifyMfaChallenge,
  verifyPassword,
} from '../services/auth.js';
import {
  decryptSecret, encryptSecret, generateRecoveryCodes, generateTotpSecret, maskSecret, randomToken, sha256, verifyTotp,
} from '../lib/crypto.js';
import { sendMail } from '../services/mail.js';
import path from 'node:path';

const rate = (max: number) => ({ rateLimit: { max, timeWindow: '1 minute' } });

export function registerAuthRoutes(app: FastifyInstance, ctx: AppContext) {
  const { db, config } = ctx;
  const webBase = config.appUrl;
  const dataDir = path.dirname(config.dbPath);

  app.post('/register', { config: rate(15) }, async (req, reply) => {
    const body = parseBody(z.object({
      name: z.string().trim().min(1).max(120),
      email: emailSchema,
      password: passwordSchema,
      deviceName: z.string().max(120).optional(),
      deviceType: z.enum(['desktop', 'mobile', 'tablet']).optional(),
    }), req.body);
    assertPasswordStrength(body.password);
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(body.email);
    if (existing) throw conflict('An account with this email already exists', 'email_in_use');
    const hash = await hashPassword(body.password);
    const userId = createUser(db, body.name, body.email, hash);
    const verifyToken = createEmailToken(db, userId, 'verify_email', 24 * 60 * 60 * 1000);
    const verifyUrl = `${webBase}/verify-email?token=${verifyToken}`;
    await sendMail(dataDir, { to: body.email, subject: 'Verify your Digital Executive Diary account', text: `Welcome. Verify your email: ${verifyUrl}` }, req.log);
    const session = createSession(db, config, userId, req, body.deviceName, body.deviceType);
    setSessionCookie(reply, session.token, config);
    audit(db, userId, 'register', body.email, req);
    const row = getUser(db, userId);
    return reply.code(201).send({
      user: publicUser(row),
      preferences: mergePreferences({}),
      session: { id: session.id, expiresAt: session.expiresAt },
      ...(config.exposeDevTokens ? { devVerifyToken: verifyToken, devVerifyUrl: verifyUrl } : {}),
    });
  });

  app.post('/login', { config: rate(20) }, async (req, reply) => {
    const body = parseBody(z.object({
      email: emailSchema,
      password: z.string().min(1).max(200),
      deviceName: z.string().max(120).optional(),
      deviceType: z.enum(['desktop', 'mobile', 'tablet']).optional(),
    }), req.body);
    const user = db.prepare('SELECT * FROM users WHERE email = ? AND deleted_at IS NULL').get(body.email) as any;
    const ok = user ? await verifyPassword(user.password_hash, body.password) : false;
    if (!user || !ok) {
      recordFailedLogin(db, body.email, req, 'invalid credentials');
      throw unauthorized('Invalid email or password', 'invalid_credentials');
    }
    if (user.mfa_enabled) {
      const challenge = signMfaChallenge(user.id, config.appSecret);
      audit(db, user.id, 'login_mfa_challenge', '', req);
      return { mfaRequired: true, challenge };
    }
    const session = createSession(db, config, user.id, req, body.deviceName, body.deviceType);
    setSessionCookie(reply, session.token, config);
    audit(db, user.id, 'login', body.email, req);
    const prefs = db.prepare('SELECT data FROM user_preferences WHERE user_id = ?').get(user.id) as any;
    return {
      user: publicUser(user),
      preferences: mergePreferences(prefs ? JSON.parse(prefs.data) : {}),
      session: { id: session.id, expiresAt: session.expiresAt },
      mfaRequired: false,
    };
  });

  app.post('/login/mfa', { config: rate(15) }, async (req, reply) => {
    const body = parseBody(z.object({
      challenge: z.string().min(10),
      code: z.string().trim().min(6).max(20),
      deviceName: z.string().max(120).optional(),
      deviceType: z.enum(['desktop', 'mobile', 'tablet']).optional(),
    }), req.body);
    const userId = verifyMfaChallenge(body.challenge, config.appSecret);
    if (!userId) throw unauthorized('MFA challenge expired. Please sign in again.', 'mfa_challenge_invalid');
    const user = getUser(db, userId);
    if (!user || !user.mfa_enabled || !user.mfa_secret_enc) throw unauthorized('MFA is not enabled', 'mfa_not_enabled');
    let valid = false;
    const secret = decryptSecret(user.mfa_secret_enc, config.appSecret);
    if (/^\d{6}$/.test(body.code)) {
      valid = verifyTotp(secret, body.code);
    } else {
      const hashes: string[] = JSON.parse(user.mfa_recovery_hashes || '[]');
      const h = sha256(body.code.toLowerCase());
      if (hashes.includes(h)) {
        valid = true;
        const remaining = hashes.filter((x) => x !== h);
        db.prepare('UPDATE users SET mfa_recovery_hashes = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(remaining), new Date().toISOString(), userId);
        audit(db, userId, 'mfa_recovery_code_used', '', req);
      }
    }
    if (!valid) {
      audit(db, userId, 'login_mfa_failed', '', req);
      throw unauthorized('Invalid authentication code', 'mfa_invalid_code');
    }
    const session = createSession(db, config, userId, req, body.deviceName, body.deviceType);
    setSessionCookie(reply, session.token, config);
    audit(db, userId, 'login', 'mfa verified', req);
    const prefs = db.prepare('SELECT data FROM user_preferences WHERE user_id = ?').get(userId) as any;
    return {
      user: publicUser(user),
      preferences: mergePreferences(prefs ? JSON.parse(prefs.data) : {}),
      session: { id: session.id, expiresAt: session.expiresAt },
      mfaRequired: false,
    };
  });

  app.post('/logout', async (req, reply) => {
    const token = (req as any).cookies?.[SESSION_COOKIE];
    const row = getSessionByToken(db, token);
    if (row) {
      db.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ?').run(new Date().toISOString(), row.session_id);
      audit(db, row.user_id, 'logout', '', req);
    }
    clearSessionCookie(reply, config);
    return { ok: true };
  });

  app.post('/logout-all', { preHandler: requireAuth }, async (req, reply) => {
    const auth = getAuth(req);
    db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(new Date().toISOString(), auth.userId);
    clearSessionCookie(reply, config);
    audit(db, auth.userId, 'logout_all', 'all devices signed out', req);
    return { ok: true };
  });

  app.get('/me', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const user = getUser(db, auth.userId);
    if (!user) throw unauthorized('Account not found', 'session_invalid');
    const prefs = db.prepare('SELECT data FROM user_preferences WHERE user_id = ?').get(auth.userId) as any;
    const profile = db.prepare('SELECT data FROM profiles WHERE user_id = ?').get(auth.userId) as any;
    return {
      user: publicUser(user),
      preferences: mergePreferences(prefs ? JSON.parse(prefs.data) : {}),
      profile: profile ? JSON.parse(profile.data) : {},
    };
  });

  app.post('/verify-email', { config: rate(20) }, async (req) => {
    const body = parseBody(z.object({ token: z.string().min(10).max(300) }), req.body);
    const userId = consumeEmailToken(db, 'verify_email', body.token);
    if (!userId) throw badRequest('Verification link is invalid or expired', 'token_invalid');
    db.prepare('UPDATE users SET email_verified = 1, updated_at = ? WHERE id = ?').run(new Date().toISOString(), userId);
    audit(db, userId, 'email_verified', '', req);
    return { ok: true };
  });

  app.post('/resend-verification', { preHandler: requireAuth, config: rate(5) }, async (req) => {
    const auth = getAuth(req);
    const user = getUser(db, auth.userId);
    if (!user) throw unauthorized();
    if (user.email_verified) return { ok: true, alreadyVerified: true };
    const token = createEmailToken(db, auth.userId, 'verify_email', 24 * 60 * 60 * 1000);
    const verifyUrl = `${webBase}/verify-email?token=${token}`;
    await sendMail(dataDir, { to: user.email, subject: 'Verify your Digital Executive Diary account', text: `Verify your email: ${verifyUrl}` }, req.log);
    return { ok: true, ...(config.exposeDevTokens ? { devVerifyToken: token, devVerifyUrl: verifyUrl } : {}) };
  });

  app.post('/forgot-password', { config: rate(8) }, async (req) => {
    const body = parseBody(z.object({ email: emailSchema }), req.body);
    const user = db.prepare('SELECT * FROM users WHERE email = ? AND deleted_at IS NULL').get(body.email) as any;
    let devToken: string | undefined;
    if (user) {
      const token = createEmailToken(db, user.id, 'reset_password', 60 * 60 * 1000);
      const resetUrl = `${webBase}/reset-password?token=${token}`;
      await sendMail(dataDir, { to: user.email, subject: 'Reset your Digital Executive Diary password', text: `Reset your password within one hour: ${resetUrl}\nIf you did not request this, ignore this email.` }, req.log);
      audit(db, user.id, 'password_reset_requested', '', req);
      if (config.exposeDevTokens) devToken = token;
    }
    return { ok: true, ...(devToken ? { devResetToken: devToken, devResetUrl: `${webBase}/reset-password?token=${devToken}` } : {}) };
  });

  app.post('/reset-password', { config: rate(10) }, async (req) => {
    const body = parseBody(z.object({ token: z.string().min(10), password: passwordSchema }), req.body);
    assertPasswordStrength(body.password);
    const userId = consumeEmailToken(db, 'reset_password', body.token);
    if (!userId) throw badRequest('Reset link is invalid or expired', 'token_invalid');
    const hash = await hashPassword(body.password);
    const now = new Date().toISOString();
    db.prepare('UPDATE users SET password_hash = ?, email_verified = 1, updated_at = ? WHERE id = ?').run(hash, now, userId);
    db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(now, userId);
    audit(db, userId, 'password_reset', 'all sessions revoked', req);
    return { ok: true };
  });

  app.post('/change-password', { preHandler: requireAuth, config: rate(10) }, async (req) => {
    const auth = getAuth(req);
    const body = parseBody(z.object({ currentPassword: z.string().min(1), newPassword: passwordSchema }), req.body);
    assertPasswordStrength(body.newPassword);
    const user = getUser(db, auth.userId);
    if (!user || !(await verifyPassword(user.password_hash, body.currentPassword))) throw unauthorized('Current password is incorrect', 'invalid_credentials');
    const hash = await hashPassword(body.newPassword);
    const now = new Date().toISOString();
    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(hash, now, auth.userId);
    db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at IS NULL').run(now, auth.userId, auth.sessionId);
    audit(db, auth.userId, 'password_changed', 'other sessions revoked', req);
    return { ok: true };
  });

  // ---- PIN ----
  app.post('/pin', { preHandler: requireAuth, config: rate(10) }, async (req) => {
    const auth = getAuth(req);
    const body = parseBody(z.object({ pin: pinSchema }), req.body);
    const hash = await hashPassword(body.pin);
    db.prepare('UPDATE users SET pin_hash = ?, updated_at = ? WHERE id = ?').run(hash, new Date().toISOString(), auth.userId);
    audit(db, auth.userId, 'pin_set', '', req);
    return { ok: true };
  });
  app.put('/pin', { preHandler: requireAuth, config: rate(10) }, async (req) => {
    const auth = getAuth(req);
    const body = parseBody(z.object({ currentPin: pinSchema, newPin: pinSchema }), req.body);
    const user = getUser(db, auth.userId);
    if (!user?.pin_hash || !(await verifyPassword(user.pin_hash, body.currentPin))) throw unauthorized('Current PIN is incorrect', 'pin_invalid');
    const hash = await hashPassword(body.newPin);
    db.prepare('UPDATE users SET pin_hash = ?, updated_at = ? WHERE id = ?').run(hash, new Date().toISOString(), auth.userId);
    audit(db, auth.userId, 'pin_changed', '', req);
    return { ok: true };
  });
  app.delete('/pin', { preHandler: requireAuth, config: rate(10) }, async (req) => {
    const auth = getAuth(req);
    const body = parseBody(z.object({ password: z.string().min(1) }), req.body ?? {});
    const user = getUser(db, auth.userId);
    if (!user || !(await verifyPassword(user.password_hash, body.password))) throw unauthorized('Password is incorrect', 'invalid_credentials');
    db.prepare('UPDATE users SET pin_hash = NULL, updated_at = ? WHERE id = ?').run(new Date().toISOString(), auth.userId);
    audit(db, auth.userId, 'pin_removed', '', req);
    return { ok: true };
  });
  app.post('/pin/verify', { preHandler: requireAuth, config: rate(20) }, async (req) => {
    const auth = getAuth(req);
    const body = parseBody(z.object({ pin: pinSchema }), req.body);
    const user = getUser(db, auth.userId);
    if (!user?.pin_hash) return { valid: true, pinSet: false };
    const valid = await verifyPassword(user.pin_hash, body.pin);
    if (!valid) {
      audit(db, auth.userId, 'pin_failed', '', req);
      throw unauthorized('Incorrect PIN', 'pin_invalid');
    }
    return { valid: true, pinSet: true };
  });

  // ---- MFA ----
  app.post('/mfa/setup', { preHandler: requireAuth, config: rate(8) }, async (req) => {
    const auth = getAuth(req);
    const user = getUser(db, auth.userId);
    if (user?.mfa_enabled) throw conflict('Multi-factor authentication is already enabled', 'mfa_already_enabled');
    const secret = generateTotpSecret();
    const enc = encryptSecret(secret, config.appSecret);
    db.prepare('UPDATE users SET mfa_secret_enc = ?, updated_at = ? WHERE id = ?').run(enc, new Date().toISOString(), auth.userId);
    const uri = `otpauth://totp/${encodeURIComponent('Digital Executive Diary')}:${encodeURIComponent(auth.email)}?secret=${secret}&issuer=${encodeURIComponent('Digital Executive Diary')}&algorithm=SHA1&digits=6&period=30`;
    return { secret, otpauthUri: uri };
  });
  app.post('/mfa/enable', { preHandler: requireAuth, config: rate(10) }, async (req) => {
    const auth = getAuth(req);
    const body = parseBody(z.object({ code: z.string().trim().regex(/^\d{6}$/) }), req.body);
    const user = getUser(db, auth.userId);
    if (!user?.mfa_secret_enc) throw badRequest('Start MFA setup first', 'mfa_not_initialized');
    const secret = decryptSecret(user.mfa_secret_enc, config.appSecret);
    if (!verifyTotp(secret, body.code)) throw badRequest('The authentication code is not valid', 'mfa_invalid_code');
    const codes = generateRecoveryCodes();
    const hashes = codes.map((c) => sha256(c.toLowerCase()));
    db.prepare('UPDATE users SET mfa_enabled = 1, mfa_recovery_hashes = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(hashes), new Date().toISOString(), auth.userId);
    audit(db, auth.userId, 'mfa_enabled', '', req);
    return { ok: true, recoveryCodes: codes };
  });
  app.post('/mfa/disable', { preHandler: requireAuth, config: rate(8) }, async (req) => {
    const auth = getAuth(req);
    const body = parseBody(z.object({ password: z.string().min(1), code: z.string().trim().min(6).max(20) }), req.body);
    const user = getUser(db, auth.userId);
    if (!user?.mfa_enabled || !user.mfa_secret_enc) throw badRequest('MFA is not enabled', 'mfa_not_enabled');
    if (!(await verifyPassword(user.password_hash, body.password))) throw unauthorized('Password is incorrect', 'invalid_credentials');
    const secret = decryptSecret(user.mfa_secret_enc, config.appSecret);
    let valid = verifyTotp(secret, body.code);
    if (!valid) {
      const hashes: string[] = JSON.parse(user.mfa_recovery_hashes || '[]');
      valid = hashes.includes(sha256(body.code.toLowerCase()));
    }
    if (!valid) throw badRequest('The authentication code is not valid', 'mfa_invalid_code');
    db.prepare('UPDATE users SET mfa_enabled = 0, mfa_secret_enc = NULL, mfa_recovery_hashes = ?, updated_at = ? WHERE id = ?').run('[]', new Date().toISOString(), auth.userId);
    audit(db, auth.userId, 'mfa_disabled', '', req);
    return { ok: true };
  });

  // ---- Sessions / devices ----
  app.get('/sessions', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const rows = db.prepare(`SELECT * FROM sessions WHERE user_id = ? AND (revoked_at IS NULL OR revoked_at > ?) ORDER BY last_seen_at DESC`)
      .all(auth.userId, new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString()) as any[];
    return { sessions: rows.map((r) => sessionInfo(r, auth.sessionId)) };
  });
  app.delete('/sessions/:id', { preHandler: requireAuth }, async (req, reply) => {
    const auth = getAuth(req);
    const { id } = req.params as { id: string };
    const row = db.prepare('SELECT * FROM sessions WHERE id = ? AND user_id = ?').get(id, auth.userId) as any;
    if (!row) throw notFound('Session not found');
    db.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ?').run(new Date().toISOString(), id);
    audit(db, auth.userId, 'device_revoked', `session ${id}`, req);
    if (id === auth.sessionId) clearSessionCookie(reply, config);
    return { ok: true };
  });
  app.delete('/sessions', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const keep = (req.query as any)?.keepCurrent !== 'false';
    const now = new Date().toISOString();
    if (keep) {
      db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at IS NULL').run(now, auth.userId, auth.sessionId);
    } else {
      db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(now, auth.userId);
    }
    audit(db, auth.userId, 'sessions_revoked', keep ? 'other sessions terminated' : 'all sessions terminated', req);
    return { ok: true };
  });

  app.get('/security-events', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const rows = db.prepare('SELECT id, type, detail, ip, user_agent, created_at FROM audit_events WHERE user_id = ? ORDER BY created_at DESC LIMIT 100').all(auth.userId) as any[];
    return {
      events: rows.map((r) => ({ id: r.id, type: r.type, detail: r.detail, ip: r.ip, userAgent: r.user_agent, createdAt: r.created_at })),
    };
  });
}
