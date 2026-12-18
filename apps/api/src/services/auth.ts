import crypto from 'node:crypto';
import argon2 from 'argon2';
import type { DB } from '../db/index.js';
import type { AppConfig } from '../config.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import { mergePreferences } from '@ded/shared';
import { HttpError, unauthorized } from '../lib/errors.js';
import { audit } from '../lib/http.js';
import type { FastifyRequest } from 'fastify';

const ARGON_OPTS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, ARGON_OPTS);
}
export async function verifyPassword(hash: string | null | undefined, password: string): Promise<boolean> {
  if (!hash) return false;
  try { return await argon2.verify(hash, password); } catch { return false; }
}

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  mfaEnabled: boolean;
  hasPin: boolean;
  createdAt: string;
}

export function publicUser(row: any): PublicUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    emailVerified: Boolean(row.email_verified),
    mfaEnabled: Boolean(row.mfa_enabled),
    hasPin: Boolean(row.pin_hash),
    createdAt: row.created_at,
  };
}

export function getUser(db: DB, userId: string): any {
  return db.prepare('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL').get(userId);
}

function detectDeviceType(ua: string, provided?: string): string {
  if (provided && ['desktop', 'mobile', 'tablet'].includes(provided)) return provided;
  if (/ipad|tablet/i.test(ua)) return 'tablet';
  if (/mobile|iphone|android/i.test(ua)) return 'mobile';
  return 'desktop';
}

export function createSession(db: DB, cfg: AppConfig, userId: string, req: FastifyRequest, deviceName?: string, deviceType?: string) {
  const id = `ses_${crypto.randomUUID()}`;
  const token = randomToken(32);
  const now = new Date();
  const expires = new Date(now.getTime() + cfg.sessionTtlDays * 24 * 60 * 60 * 1000);
  const ua = String(req.headers['user-agent'] ?? '').slice(0, 400);
  db.prepare(`
    INSERT INTO sessions (id, user_id, token_hash, device_name, device_type, user_agent, ip, created_at, last_seen_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, userId, sha256(token), (deviceName || 'Diary device').slice(0, 120), detectDeviceType(ua, deviceType), ua, req.ip ?? '', now.toISOString(), now.toISOString(), expires.toISOString());
  return { token, id, expiresAt: expires.toISOString() };
}

export function sessionInfo(row: any, currentSessionId?: string) {
  return {
    id: row.id,
    deviceName: row.device_name,
    deviceType: row.device_type,
    userAgent: row.user_agent,
    ip: row.ip,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    current: row.id === currentSessionId,
  };
}

export function createEmailToken(db: DB, userId: string, purpose: 'verify_email' | 'reset_password', ttlMs: number): string {
  const token = randomToken(32);
  const now = new Date();
  db.prepare('INSERT INTO email_tokens (id, user_id, purpose, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(`tok_${crypto.randomUUID()}`, userId, purpose, sha256(token), new Date(now.getTime() + ttlMs).toISOString(), now.toISOString());
  return token;
}

export function consumeEmailToken(db: DB, purpose: string, token: string): string | null {
  const hash = sha256(token);
  const row = db.prepare('SELECT * FROM email_tokens WHERE token_hash = ? AND purpose = ? AND used_at IS NULL').get(hash, purpose) as any;
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) return null;
  db.prepare('UPDATE email_tokens SET used_at = ? WHERE id = ?').run(new Date().toISOString(), row.id);
  return row.user_id;
}

export function createUser(db: DB, name: string, email: string, passwordHash: string): string {
  const id = `usr_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  const tx = db.transaction(() => {
    db.prepare('INSERT INTO users (id, email, name, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, email, name, passwordHash, now, now);
    db.prepare('INSERT INTO profiles (user_id, data, updated_at) VALUES (?, ?, ?)').run(id, '{}', now);
    db.prepare('INSERT INTO user_preferences (user_id, data, updated_at) VALUES (?, ?, ?)').run(id, JSON.stringify(mergePreferences({})), now);
  });
  tx();
  return id;
}

// Signed short-lived MFA challenge token
export function signMfaChallenge(userId: string, secret: Buffer): string {
  const exp = Date.now() + 5 * 60 * 1000;
  const payload = `${userId}.${exp}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${Buffer.from(payload).toString('base64url')}.${sig}`;
}
export function verifyMfaChallenge(token: string, secret: Buffer): string | null {
  try {
    const [payloadB64, sig] = token.split('.');
    const payload = Buffer.from(payloadB64, 'base64url').toString('utf8');
    const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    const [userId, exp] = payload.split('.');
    if (Number(exp) < Date.now()) return null;
    return userId;
  } catch { return null; }
}

export function assertPasswordStrength(password: string) {
  if (password.length < 10) throw new HttpError(400, 'weak_password', 'Password must be at least 10 characters long');
  if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
    throw new HttpError(400, 'weak_password', 'Password must include letters and numbers');
  }
}

export function recordFailedLogin(db: DB, email: string, req: FastifyRequest, reason: string) {
  audit(db, null, 'login_failed', `${email}: ${reason}`, req);
}

export function requireVerifiedIfConfigured(): void {
  // Verification is recorded and surfaced in the UI. Enforcement can be enabled with REQUIRE_EMAIL_VERIFIED=true.
  if (process.env.REQUIRE_EMAIL_VERIFIED === 'true') {
    throw new HttpError(403, 'email_not_verified', 'Please verify your email address first');
  }
}

export { unauthorized };
