import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { SYNCABLE_ENTITIES, mergePreferences } from '@ded/shared';
import type { AppContext } from '../context.js';
import { getAuth, requireAuth, clearSessionCookie, audit } from '../lib/http.js';
import { parseBody } from '../lib/validate.js';
import { badRequest, unauthorized } from '../lib/errors.js';
import { getUser, publicUser, verifyPassword } from '../services/auth.js';
import { listOwnedRows, rowToData } from '../services/sync.js';

export function registerAccountRoutes(app: FastifyInstance, ctx: AppContext) {
  const { db, config } = ctx;

  app.get('/profile', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const row = db.prepare('SELECT data, updated_at FROM profiles WHERE user_id = ?').get(auth.userId) as any;
    return { profile: row ? JSON.parse(row.data) : {}, updatedAt: row?.updated_at ?? null };
  });

  app.post('/name', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const body = parseBody(z.object({ name: z.string().trim().min(1).max(120) }), req.body);
    const now = new Date().toISOString();
    db.prepare('UPDATE users SET name = ?, updated_at = ? WHERE id = ?').run(body.name, now, auth.userId);
    audit(db, auth.userId, 'profile_name_changed', '', req);
    const user = getUser(db, auth.userId);
    return { user: publicUser(user) };
  });

  app.put('/profile', { preHandler: requireAuth }, async (req, reply) => {
    const auth = getAuth(req);
    const body = parseBody(z.object({ profile: z.record(z.unknown()) }), req.body);
    const serialized = JSON.stringify(body.profile);
    if (serialized.length > 200_000) throw badRequest('Profile data is too large', 'too_large');
    const now = new Date().toISOString();
    db.prepare(`INSERT INTO profiles (user_id, data, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`).run(auth.userId, serialized, now);
    return reply.send({ ok: true, updatedAt: now });
  });

  app.get('/preferences', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const row = db.prepare('SELECT data FROM user_preferences WHERE user_id = ?').get(auth.userId) as any;
    return { preferences: mergePreferences(row ? JSON.parse(row.data) : {}) };
  });

  app.put('/preferences', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const body = parseBody(z.object({ preferences: z.record(z.unknown()) }), req.body);
    const row = db.prepare('SELECT data FROM user_preferences WHERE user_id = ?').get(auth.userId) as any;
    const current = row ? JSON.parse(row.data) : {};
    const merged = mergePreferences({ ...current, ...body.preferences });
    // Validate AI provider ids belong to the user
    if (merged.ai.primaryProviderId) {
      const p = db.prepare('SELECT id FROM ai_provider_configs WHERE id = ? AND user_id = ?').get(merged.ai.primaryProviderId, auth.userId);
      if (!p) merged.ai.primaryProviderId = null;
    }
    if (merged.ai.fallbackProviderId) {
      const p = db.prepare('SELECT id FROM ai_provider_configs WHERE id = ? AND user_id = ?').get(merged.ai.fallbackProviderId, auth.userId);
      if (!p) merged.ai.fallbackProviderId = null;
    }
    db.prepare(`INSERT INTO user_preferences (user_id, data, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`)
      .run(auth.userId, JSON.stringify(merged), new Date().toISOString());
    return { preferences: merged };
  });

  app.get('/export', { preHandler: requireAuth }, async (req, reply) => {
    const auth = getAuth(req);
    const user = getUser(db, auth.userId);
    if (!user) throw unauthorized();
    const data: Record<string, unknown[]> = {};
    for (const entity of SYNCABLE_ENTITIES) {
      const rows = listOwnedRows(db, entity, auth.userId, false);
      data[entity] = rows.map((r) => rowToData(entity, r));
    }
    const profile = db.prepare('SELECT data FROM profiles WHERE user_id = ?').get(auth.userId) as any;
    const prefs = db.prepare('SELECT data FROM user_preferences WHERE user_id = ?').get(auth.userId) as any;
    const shares = db.prepare(`SELECT resource_type, resource_id, permission, created_at, revoked_at FROM sharing_permissions WHERE owner_id = ?`).all(auth.userId);
    const exportPayload = {
      format: 'digital-executive-diary-export',
      formatVersion: 1,
      exportedAt: new Date().toISOString(),
      user: publicUser(user),
      profile: profile ? JSON.parse(profile.data) : {},
      preferences: mergePreferences(prefs ? JSON.parse(prefs.data) : {}),
      data,
      sharingPermissions: shares,
    };
    audit(db, auth.userId, 'export_created', '', req);
    reply.header('Content-Disposition', `attachment; filename="executive-diary-export-${new Date().toISOString().slice(0, 10)}.json"`);
    return reply.type('application/json').send(JSON.stringify(exportPayload, null, 2));
  });

  app.delete('/', { preHandler: requireAuth }, async (req, reply) => {
    const auth = getAuth(req);
    const body = parseBody(z.object({ password: z.string().min(1) }), req.body);
    const user = getUser(db, auth.userId);
    if (!user || !(await verifyPassword(user.password_hash, body.password))) throw unauthorized('Password is incorrect', 'invalid_credentials');
    const userDir = path.join(config.uploadDir, auth.userId);
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch { /* directory may not exist */ }
    db.prepare('DELETE FROM users WHERE id = ?').run(auth.userId);
    clearSessionCookie(reply, config);
    req.log.info({ userId: auth.userId }, 'account deleted');
    return { ok: true };
  });
}
