import type { FastifyRequest, FastifyReply } from 'fastify';
import crypto from 'node:crypto';
import { HttpError, unauthorized } from './errors.js';
import { sha256 } from './crypto.js';
import type { AppConfig } from '../config.js';
import type { DB } from '../db/index.js';

export const SESSION_COOKIE = 'ded_session';

export interface AuthContext {
  userId: string;
  sessionId: string;
  email: string;
  name: string;
  emailVerified: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthContext;
    appConfig: AppConfig;
    appDb: DB;
  }
}

export function audit(
  db: DB, userId: string | null, type: string, detail = '', req?: FastifyRequest
) {
  try {
    db.prepare('INSERT INTO audit_events (id, user_id, type, detail, ip, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(`aud_${crypto.randomUUID()}`, userId, type, detail.slice(0, 1000), req?.ip ?? '', (req?.headers['user-agent'] ?? '').slice(0, 400), new Date().toISOString());
  } catch (err) {
    req?.log?.warn({ err }, 'audit write failed');
  }
}

export function getSessionByToken(db: DB, token: string | undefined) {
  if (!token) return null;
  const hash = sha256(token);
  const row = db.prepare(`
    SELECT s.id AS session_id, s.user_id, s.expires_at, s.revoked_at, s.last_seen_at,
           u.email, u.name, u.email_verified, u.deleted_at AS user_deleted_at
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).get(hash) as any;
  if (!row) return null;
  if (row.revoked_at || row.user_deleted_at) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) return null;
  return row;
}

export async function requireAuth(req: FastifyRequest, _reply: FastifyReply) {
  const token = (req as any).cookies?.[SESSION_COOKIE];
  const row = getSessionByToken(req.appDb, token);
  if (!row) throw unauthorized('Authentication required or session expired', 'session_invalid');
  const now = Date.now();
  if (now - new Date(row.last_seen_at).getTime() > 5 * 60 * 1000) {
    req.appDb.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(new Date(now).toISOString(), row.session_id);
  }
  req.auth = {
    userId: row.user_id,
    sessionId: row.session_id,
    email: row.email,
    name: row.name,
    emailVerified: Boolean(row.email_verified),
  };
}

export function getAuth(req: FastifyRequest): AuthContext {
  if (!req.auth) throw new HttpError(401, 'unauthorized', 'Authentication required');
  return req.auth;
}

export function setSessionCookie(reply: FastifyReply, token: string, cfg: AppConfig) {
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: cfg.cookieSecure,
    maxAge: cfg.sessionTtlDays * 24 * 60 * 60,
  });
}

export function clearSessionCookie(reply: FastifyReply, cfg: AppConfig) {
  reply.clearCookie(SESSION_COOKIE, { path: '/', httpOnly: true, sameSite: 'lax', secure: cfg.cookieSecure });
}
