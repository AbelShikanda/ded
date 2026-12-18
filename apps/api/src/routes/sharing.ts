import type { FastifyInstance } from 'fastify';
import crypto from 'node:crypto';
import { z } from 'zod';
import { SYNC_ENTITIES, normalizePrivacy, type ShareableResourceType } from '@ded/shared';
import type { AppContext } from '../context.js';
import { audit, getAuth, requireAuth } from '../lib/http.js';
import { parseBody, emailSchema } from '../lib/validate.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { checkAccess, getResourceRow, isShareableAvailable, RESOURCE_TABLES } from '../services/access.js';
import { getOwnedRow, rowToData, pushSyncOps } from '../services/sync.js';

const resourceTypeSchema = z.enum(['entry', 'report', 'knowledge_item', 'document']);
const permissionSchema = z.enum(['view', 'comment', 'edit']);

function resourceSummary(db: any, type: ShareableResourceType, row: Record<string, any>, owner: any) {
  const data = rowToData(RESOURCE_TABLES[type].entity as any, row);
  return {
    resourceType: type,
    resourceId: row.id,
    data,
    updatedAt: row.updated_at,
    owner: owner ? { id: owner.id, name: owner.name, email: owner.email } : null,
  };
}

export function registerSharingRoutes(app: FastifyInstance, ctx: AppContext) {
  const { db } = ctx;

  app.post('/', { preHandler: requireAuth }, async (req, reply) => {
    const auth = getAuth(req);
    const body = parseBody(z.object({
      resourceType: resourceTypeSchema,
      resourceId: z.string().min(1),
      granteeEmail: emailSchema,
      permission: permissionSchema,
      confirmRestricted: z.boolean().optional(),
    }), req.body);
    const row = getResourceRow(db, body.resourceType, body.resourceId);
    if (!row || row.user_id !== auth.userId) throw notFound('Resource not found');
    if (!isShareableAvailable(row)) throw badRequest('This record is not marked as shareable. Enable "Shareable" in its privacy settings first.', 'not_shareable');
    const privacy = normalizePrivacy(JSON.parse(row.privacy ?? '{}'));
    if (privacy.restricted && !body.confirmRestricted) {
      throw conflict('This record is restricted. Explicit confirmation is required to share it.', 'restricted_confirmation_required');
    }
    if (body.granteeEmail === auth.email) throw badRequest('You cannot share a record with yourself', 'self_share');
    const grantee = db.prepare('SELECT id, name, email FROM users WHERE email = ? AND deleted_at IS NULL').get(body.granteeEmail) as any;
    if (!grantee) throw notFound('No account exists for that email address', 'grantee_not_found');
    const now = new Date().toISOString();
    const existing = db.prepare(`SELECT * FROM sharing_permissions WHERE resource_type = ? AND resource_id = ? AND grantee_id = ? AND revoked_at IS NULL`)
      .get(body.resourceType, body.resourceId, grantee.id) as any;
    let shareId: string;
    let action: string;
    if (existing) {
      db.prepare('UPDATE sharing_permissions SET permission = ? WHERE id = ?').run(body.permission, existing.id);
      shareId = existing.id;
      action = 'permission_updated';
    } else {
      shareId = `shr_${crypto.randomUUID()}`;
      db.prepare(`INSERT INTO sharing_permissions (id, owner_id, resource_type, resource_id, grantee_id, permission, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(shareId, auth.userId, body.resourceType, body.resourceId, grantee.id, body.permission, now);
      action = 'shared';
    }
    db.prepare(`INSERT INTO sharing_history (id, owner_id, resource_type, resource_id, grantee_id, grantee_email, action, permission, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(`shh_${crypto.randomUUID()}`, auth.userId, body.resourceType, body.resourceId, grantee.id, grantee.email, action, body.permission, privacy.restricted ? 'restricted record shared with explicit confirmation' : '', now);
    audit(db, auth.userId, 'share_granted', `${body.resourceType}:${body.resourceId} -> ${grantee.email} (${body.permission})`, req);
    return reply.code(existing ? 200 : 201).send({ share: { id: shareId, grantee: { id: grantee.id, name: grantee.name, email: grantee.email }, permission: body.permission, createdAt: existing?.created_at ?? now } });
  });

  app.get('/resource/:type/:id', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const { type, id } = req.params as { type: ShareableResourceType; id: string };
    if (!RESOURCE_TABLES[type]) throw notFound();
    const row = getResourceRow(db, type, id);
    if (!row || row.user_id !== auth.userId) throw notFound('Resource not found');
    const active = db.prepare(`SELECT sp.*, u.name AS grantee_name, u.email AS grantee_email FROM sharing_permissions sp JOIN users u ON u.id = sp.grantee_id
      WHERE sp.resource_type = ? AND sp.resource_id = ? AND sp.owner_id = ? AND sp.revoked_at IS NULL ORDER BY sp.created_at DESC`).all(type, id, auth.userId) as any[];
    const history = db.prepare(`SELECT * FROM sharing_history WHERE resource_type = ? AND resource_id = ? AND owner_id = ? ORDER BY created_at DESC LIMIT 100`).all(type, id, auth.userId) as any[];
    return {
      shares: active.map((s) => ({ id: s.id, permission: s.permission, createdAt: s.created_at, grantee: { id: s.grantee_id, name: s.grantee_name, email: s.grantee_email } })),
      history: history.map((h) => ({ id: h.id, action: h.action, permission: h.permission, granteeEmail: h.grantee_email, detail: h.detail, createdAt: h.created_at })),
      shareable: isShareableAvailable(row),
      restricted: normalizePrivacy(JSON.parse(row.privacy ?? '{}')).restricted,
    };
  });

  app.delete('/:id', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const { id } = req.params as { id: string };
    const perm = db.prepare('SELECT sp.*, u.email AS grantee_email FROM sharing_permissions sp JOIN users u ON u.id = sp.grantee_id WHERE sp.id = ? AND sp.owner_id = ?').get(id, auth.userId) as any;
    if (!perm) throw notFound('Share not found');
    if (!perm.revoked_at) {
      const now = new Date().toISOString();
      db.prepare('UPDATE sharing_permissions SET revoked_at = ? WHERE id = ?').run(now, id);
      db.prepare(`INSERT INTO sharing_history (id, owner_id, resource_type, resource_id, grantee_id, grantee_email, action, permission, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, 'revoked', ?, '', ?)`)
        .run(`shh_${crypto.randomUUID()}`, auth.userId, perm.resource_type, perm.resource_id, perm.grantee_id, perm.grantee_email, perm.permission, now);
      audit(db, auth.userId, 'share_revoked', `${perm.resource_type}:${perm.resource_id} from ${perm.grantee_email}`, req);
    }
    return { ok: true };
  });

  app.get('/granted-by-me', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const perms = db.prepare(`SELECT sp.*, u.name AS grantee_name, u.email AS grantee_email FROM sharing_permissions sp JOIN users u ON u.id = sp.grantee_id
      WHERE sp.owner_id = ? AND sp.revoked_at IS NULL ORDER BY sp.created_at DESC`).all(auth.userId) as any[];
    const items: any[] = [];
    for (const p of perms) {
      if (!RESOURCE_TABLES[p.resource_type as ShareableResourceType]) continue;
      const row = getResourceRow(db, p.resource_type, p.resource_id);
      if (!row) continue;
      let title = row.title ?? row.description ?? row.id;
      if (p.resource_type === 'entry' && !row.title) title = 'Untitled entry';
      items.push({
        shareId: p.id, resourceType: p.resource_type, resourceId: p.resource_id, permission: p.permission,
        sharedAt: p.created_at, title, shareable: isShareableAvailable(row),
        grantee: { id: p.grantee_id, name: p.grantee_name, email: p.grantee_email },
      });
    }
    return { items };
  });

  app.get('/shared-with-me', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const perms = db.prepare('SELECT * FROM sharing_permissions WHERE grantee_id = ? AND revoked_at IS NULL ORDER BY created_at DESC').all(auth.userId) as any[];
    const out: any[] = [];
    for (const p of perms) {
      if (!RESOURCE_TABLES[p.resource_type as ShareableResourceType]) continue;
      const row = getResourceRow(db, p.resource_type, p.resource_id);
      if (!row || !isShareableAvailable(row)) continue;
      const owner = db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(row.user_id) as any;
      out.push({ shareId: p.id, permission: p.permission, sharedAt: p.created_at, ...resourceSummary(db, p.resource_type, row, owner) });
    }
    return { items: out };
  });

  app.get('/shared/:type/:id', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const { type, id } = req.params as { type: ShareableResourceType; id: string };
    if (!RESOURCE_TABLES[type]) throw notFound();
    const access = checkAccess(db, auth.userId, type, id, 'view');
    if (!access) throw forbidden('You do not have access to this record', 'no_access');
    const owner = db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(access.ownerId) as any;
    const comments = db.prepare(`SELECT c.id, c.content, c.created_at, c.updated_at, c.author_id, u.name AS author_name FROM entry_comments c JOIN users u ON u.id = c.author_id
      WHERE c.resource_type = ? AND c.resource_id = ? AND c.deleted_at IS NULL ORDER BY c.created_at ASC`).all(type, id) as any[];
    return {
      ...resourceSummary(db, type, access.row, owner),
      permission: access.role,
      comments: comments.map((c) => ({ id: c.id, content: c.content, authorId: c.author_id, authorName: c.author_name, createdAt: c.created_at, updatedAt: c.updated_at })),
    };
  });

  app.put('/shared/entry/:id', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const { id } = req.params as { id: string };
    const access = checkAccess(db, auth.userId, 'entry', id, 'edit');
    if (!access || access.role !== 'edit') throw forbidden('Edit permission is required', 'no_access');
    const body = parseBody(z.object({
      title: z.string().max(400).optional(),
      contentHtml: z.string().max(400000).optional(),
      contentText: z.string().max(400000).optional(),
      blocks: z.array(z.unknown()).optional(),
      mode: z.enum(['rich', 'blocks']).optional(),
    }), req.body);
    const row = access.row;
    const existing = rowToData('entries', row);
    const merged = {
      ...existing,
      ...body,
      updatedAt: new Date().toISOString(),
      version: row.version,
    };
    const result = pushSyncOps(db, access.ownerId, [{
      entity: 'entries', id, op: 'upsert', baseVersion: row.version, data: merged, force: true, clientUpdatedAt: merged.updatedAt,
    }]);
    if (result.errors.length) throw badRequest(result.errors[0].error);
    audit(db, auth.userId, 'shared_entry_edited', `entry:${id}`, req);
    return { ok: true, entry: merged };
  });

  app.get('/comments/:type/:id', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const { type, id } = req.params as { type: ShareableResourceType; id: string };
    if (!RESOURCE_TABLES[type]) throw notFound();
    const access = checkAccess(db, auth.userId, type, id, 'view');
    if (!access) throw forbidden('You do not have access to this record', 'no_access');
    const comments = db.prepare(`SELECT c.id, c.content, c.created_at, c.updated_at, c.author_id, u.name AS author_name FROM entry_comments c JOIN users u ON u.id = c.author_id
      WHERE c.resource_type = ? AND c.resource_id = ? AND c.deleted_at IS NULL ORDER BY c.created_at ASC`).all(type, id) as any[];
    return { comments: comments.map((c) => ({ id: c.id, content: c.content, authorId: c.author_id, authorName: c.author_name, createdAt: c.created_at })) };
  });

  app.post('/comments/:type/:id', { preHandler: requireAuth }, async (req, reply) => {
    const auth = getAuth(req);
    const { type, id } = req.params as { type: ShareableResourceType; id: string };
    if (!RESOURCE_TABLES[type]) throw notFound();
    const access = checkAccess(db, auth.userId, type, id, 'comment');
    if (!access) throw forbidden('Comment permission is required', 'no_access');
    const body = parseBody(z.object({ content: z.string().trim().min(1).max(5000) }), req.body);
    const commentId = `cmt_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    db.prepare('INSERT INTO entry_comments (id, resource_type, resource_id, author_id, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(commentId, type, id, auth.userId, body.content, now, now);
    if (access.ownerId !== auth.userId) {
      audit(db, access.ownerId, 'comment_added', `${type}:${id} by ${auth.email}`, req);
    }
    return reply.code(201).send({ comment: { id: commentId, content: body.content, authorId: auth.userId, authorName: auth.name, createdAt: now } });
  });

  app.delete('/comments/:id', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const { id } = req.params as { id: string };
    const comment = db.prepare('SELECT * FROM entry_comments WHERE id = ?').get(id) as any;
    if (!comment) throw notFound('Comment not found');
    const row = getResourceRow(db, comment.resource_type, comment.resource_id);
    const isOwner = row && row.user_id === auth.userId;
    if (comment.author_id !== auth.userId && !isOwner) throw forbidden('Not allowed');
    db.prepare('UPDATE entry_comments SET deleted_at = ? WHERE id = ?').run(new Date().toISOString(), id);
    return { ok: true };
  });
}
