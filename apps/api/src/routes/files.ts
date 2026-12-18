import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { AppContext } from '../context.js';
import { getAuth, requireAuth } from '../lib/http.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';

const IMAGE_OR_TEXT = /^(image\/(png|jpeg|webp|gif)|application\/pdf|text\/plain|text\/markdown|text\/csv)$/i;

export function registerFileRoutes(app: FastifyInstance, ctx: AppContext) {
  const { db, config } = ctx;

  app.post('/', { preHandler: requireAuth }, async (req, reply) => {
    const auth = getAuth(req);
    const file = await req.file({ limits: { fileSize: config.maxUploadBytes } });
    if (!file) throw badRequest('No file uploaded', 'no_file');
    const buffer = await file.toBuffer();
    if (file.file.truncated) throw badRequest('File exceeds the maximum allowed size', 'file_too_large');
    const id = `fil_${crypto.randomUUID()}`;
    const safeName = path.basename(file.filename || 'attachment').replace(/[^\w.\- ()\[\]]/g, '_').slice(0, 200) || 'attachment';
    const dir = path.join(config.uploadDir, auth.userId);
    fs.mkdirSync(dir, { recursive: true });
    const storageKey = id;
    fs.writeFileSync(path.join(dir, storageKey), buffer);
    db.prepare('INSERT INTO files (id, user_id, filename, mime_type, size, storage_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, auth.userId, safeName, file.mimetype || 'application/octet-stream', buffer.length, storageKey, new Date().toISOString());
    return reply.code(201).send({ file: { id, name: safeName, mime: file.mimetype || 'application/octet-stream', size: buffer.length, storageKey } });
  });

  app.get('/:id', { preHandler: requireAuth }, async (req, reply) => {
    const auth = getAuth(req);
    const { id } = req.params as { id: string };
    const row = db.prepare('SELECT * FROM files WHERE id = ?').get(id) as any;
    if (!row) throw notFound('File not found');
    let allowed = row.user_id === auth.userId;
    if (!allowed) {
      const sharedDoc = db.prepare(`SELECT kd.id FROM knowledge_documents kd JOIN sharing_permissions sp ON sp.resource_type = 'document' AND sp.resource_id = kd.id
        WHERE kd.storage_key = ? AND kd.deleted_at IS NULL AND sp.grantee_id = ? AND sp.revoked_at IS NULL`).get(id, auth.userId);
      if (sharedDoc) allowed = true;
    }
    if (!allowed) {
      const sharedEntry = db.prepare(`SELECT e.id FROM diary_entries e JOIN sharing_permissions sp ON sp.resource_type = 'entry' AND sp.resource_id = e.id
        WHERE e.deleted_at IS NULL AND sp.grantee_id = ? AND sp.revoked_at IS NULL AND EXISTS (SELECT 1 FROM json_each(e.attachments) WHERE json_extract(value, '$.id') = ?)`).get(auth.userId, id);
      if (sharedEntry) allowed = true;
    }
    if (!allowed) throw forbidden('You do not have access to this file', 'no_access');
    const filePath = path.join(config.uploadDir, row.user_id, row.storage_key);
    if (!fs.existsSync(filePath)) throw notFound('File contents are missing');
    const inline = IMAGE_OR_TEXT.test(row.mime_type) && req.query && (req.query as any).download !== '1';
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Cache-Control', 'private, max-age=300');
    reply.header('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(row.filename)}"`);
    return reply.type(row.mime_type || 'application/octet-stream').send(fs.createReadStream(filePath));
  });

  app.delete('/:id', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const { id } = req.params as { id: string };
    const row = db.prepare('SELECT * FROM files WHERE id = ? AND user_id = ?').get(id, auth.userId) as any;
    if (!row) throw notFound('File not found');
    try { fs.rmSync(path.join(config.uploadDir, row.user_id, row.storage_key), { force: true }); } catch { /* ignore */ }
    db.prepare('DELETE FROM files WHERE id = ?').run(id);
    return { ok: true };
  });
}
