import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { z } from 'zod';
import { DEFAULT_PRIVACY, normalizePrivacy } from '@ded/shared';
import type { AppContext } from '../context.js';
import { getAuth, requireAuth, audit } from '../lib/http.js';
import { parseBody } from '../lib/validate.js';
import { badRequest, notFound } from '../lib/errors.js';
import { chunkText, extractDocumentText, isSupportedDocument } from '../services/extract.js';
import { getOwnedRow, pushSyncOps, rowToData } from '../services/sync.js';

export function registerKnowledgeRoutes(app: FastifyInstance, ctx: AppContext) {
  const { db, config } = ctx;

  app.post('/documents', { preHandler: requireAuth }, async (req, reply) => {
    const auth = getAuth(req);
    const parts = req.parts({ limits: { fileSize: config.maxUploadBytes, files: 1 } });
    let filePart: any = null;
    const fields: Record<string, string> = {};
    let buffer: Buffer | null = null;
    for await (const part of parts) {
      if (part.type === 'file') {
        filePart = part;
        buffer = await part.toBuffer();
        if (part.file.truncated) throw badRequest('File exceeds the maximum allowed size', 'file_too_large');
      } else {
        fields[part.fieldname] = String(part.value ?? '');
      }
    }
    if (!filePart || !buffer) throw badRequest('No document uploaded', 'no_file');
    const filename = path.basename(filePart.filename || 'document').slice(0, 200);
    if (!isSupportedDocument(filename, filePart.mimetype)) {
      throw badRequest(`Unsupported document format. Supported: PDF, DOCX, TXT, MD, CSV, JSON, XLSX, XLS, PPTX, RTF`, 'unsupported_format');
    }
    const docId = `doc_${crypto.randomUUID()}`;
    const fileId = `fil_${crypto.randomUUID()}`;
    const dir = path.join(config.uploadDir, auth.userId);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, fileId), buffer);
    db.prepare('INSERT INTO files (id, user_id, filename, mime_type, size, storage_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(fileId, auth.userId, filename, filePart.mimetype || 'application/octet-stream', buffer.length, fileId, new Date().toISOString());

    let extractedText = '';
    let processingStatus: 'ready' | 'failed' = 'ready';
    let processingError: string | null = null;
    let chunks: string[] = [];
    try {
      extractedText = (await extractDocumentText(filename, filePart.mimetype, buffer)).trim();
      if (!extractedText) {
        processingStatus = 'failed';
        processingError = 'No extractable text was found in this document (it may be scanned images).';
      } else {
        chunks = chunkText(extractedText);
      }
    } catch (err: any) {
      processingStatus = 'failed';
      processingError = err?.message ? String(err.message).slice(0, 500) : 'Document processing failed';
      req.log.warn({ err }, 'document extraction failed');
    }
    let privacy = DEFAULT_PRIVACY;
    try { if (fields.privacy) privacy = normalizePrivacy(JSON.parse(fields.privacy)); } catch { /* default */ }
    let tags: string[] = [];
    try { if (fields.tags) tags = JSON.parse(fields.tags); } catch { tags = fields.tags.split(',').map((t) => t.trim()).filter(Boolean); }
    const now = new Date().toISOString();
    const title = (fields.title || filename.replace(/\.[^.]+$/, '')).slice(0, 300);
    const data = {
      id: docId, createdAt: now, updatedAt: now, deletedAt: null,
      title, filename, mimeType: filePart.mimetype || 'application/octet-stream', size: buffer.length,
      category: (fields.category || 'general').slice(0, 80), tags,
      processingStatus, processingError, textLength: extractedText.length, chunkCount: chunks.length,
      extractedText: extractedText.slice(0, 500000), storageKey: fileId, privacy,
    };
    const result = pushSyncOps(db, auth.userId, [{ entity: 'knowledge_documents', id: docId, op: 'upsert', baseVersion: 0, data }]);
    if (result.errors.length) throw badRequest(result.errors[0].error);
    for (let i = 0; i < chunks.length; i++) {
      db.prepare('INSERT INTO knowledge_chunks (id, user_id, document_id, chunk_index, content, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(`chk_${crypto.randomUUID()}`, auth.userId, docId, i, chunks[i], now);
    }
    const row = getOwnedRow(db, 'knowledge_documents', auth.userId, docId)!;
    audit(db, auth.userId, 'document_uploaded', `${filename} (${processingStatus})`, req);
    return reply.code(201).send({ document: rowToData('knowledge_documents', row), version: result.applied[0]?.version ?? 1 });
  });

  app.get('/documents', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const rows = db.prepare('SELECT * FROM knowledge_documents WHERE user_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC').all(auth.userId) as any[];
    return { documents: rows.map((r) => ({ ...rowToData('knowledge_documents', r), extractedText: undefined })) };
  });

  app.get('/documents/:id', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const { id } = req.params as { id: string };
    const row = getOwnedRow(db, 'knowledge_documents', auth.userId, id);
    if (!row || row.deleted_at) throw notFound('Document not found');
    const chunks = db.prepare('SELECT chunk_index, content FROM knowledge_chunks WHERE user_id = ? AND document_id = ? ORDER BY chunk_index').all(auth.userId, id);
    return { document: rowToData('knowledge_documents', row), chunks };
  });

  app.post('/documents/:id/reprocess', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const { id } = req.params as { id: string };
    const row = getOwnedRow(db, 'knowledge_documents', auth.userId, id);
    if (!row || row.deleted_at) throw notFound('Document not found');
    if (!row.storage_key) throw badRequest('Original file is not available for reprocessing');
    const filePath = path.join(config.uploadDir, auth.userId, row.storage_key);
    if (!fs.existsSync(filePath)) throw badRequest('Original file is missing from storage');
    const buffer = fs.readFileSync(filePath);
    let extractedText = '';
    let processingStatus: 'ready' | 'failed' = 'ready';
    let processingError: string | null = null;
    let chunks: string[] = [];
    try {
      extractedText = (await extractDocumentText(row.filename, row.mime_type, buffer)).trim();
      if (!extractedText) { processingStatus = 'failed'; processingError = 'No extractable text was found in this document.'; }
      else chunks = chunkText(extractedText);
    } catch (err: any) {
      processingStatus = 'failed'; processingError = String(err?.message ?? 'Document processing failed').slice(0, 500);
    }
    const now = new Date().toISOString();
    const data = { ...rowToData('knowledge_documents', row), processingStatus, processingError, textLength: extractedText.length, chunkCount: chunks.length, extractedText: extractedText.slice(0, 500000), updatedAt: now };
    pushSyncOps(db, auth.userId, [{ entity: 'knowledge_documents', id, op: 'upsert', baseVersion: row.version, data, force: true }]);
    db.prepare('DELETE FROM knowledge_chunks WHERE user_id = ? AND document_id = ?').run(auth.userId, id);
    for (let i = 0; i < chunks.length; i++) {
      db.prepare('INSERT INTO knowledge_chunks (id, user_id, document_id, chunk_index, content, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(`chk_${crypto.randomUUID()}`, auth.userId, id, i, chunks[i], now);
    }
    return { ok: true, processingStatus, processingError, chunkCount: chunks.length };
  });

  app.delete('/documents/:id', { preHandler: requireAuth }, async (req) => {
    const auth = getAuth(req);
    const { id } = req.params as { id: string };
    const row = getOwnedRow(db, 'knowledge_documents', auth.userId, id);
    if (!row) throw notFound('Document not found');
    pushSyncOps(db, auth.userId, [{ entity: 'knowledge_documents', id, op: 'delete', baseVersion: row.version, force: true, clientUpdatedAt: new Date().toISOString() }]);
    db.prepare('DELETE FROM knowledge_chunks WHERE user_id = ? AND document_id = ?').run(auth.userId, id);
    if (row.storage_key) {
      try { fs.rmSync(path.join(config.uploadDir, auth.userId, row.storage_key), { force: true }); } catch { /* ignore */ }
      db.prepare('DELETE FROM files WHERE id = ? AND user_id = ?').run(row.storage_key, auth.userId);
    }
    audit(db, auth.userId, 'document_deleted', id, req);
    return { ok: true };
  });

  app.get('/search', { preHandler: requireAuth }, async (req, reply) => {
    const auth = getAuth(req);
    const q = String((req.query as any).q ?? '').trim();
    if (q.length < 2) return { results: [] };
    const terms = q.split(/\s+/).slice(0, 8);
    const like = `%${q.replace(/[%_]/g, '')}%`;
    const docs = db.prepare(`SELECT id, title, category FROM knowledge_documents WHERE user_id = ? AND deleted_at IS NULL AND processing_status = 'ready' LIMIT 50`).all(auth.userId) as any[];
    const docTitles = new Map(docs.map((d) => [d.id, d.title]));
    const chunkRows = db.prepare(`SELECT document_id, chunk_index, content FROM knowledge_chunks WHERE user_id = ? AND content LIKE ? ORDER BY chunk_index LIMIT 200`).all(auth.userId, like) as any[];
    const items = db.prepare(`SELECT id, title, type, content FROM knowledge_items WHERE user_id = ? AND deleted_at IS NULL AND (title LIKE ? OR content LIKE ?) LIMIT 50`).all(auth.userId, like, like) as any[];
    const score = (content: string) => terms.reduce((n, t) => n + (content.toLowerCase().split(t.toLowerCase()).length - 1), 0);
    const results = [
      ...chunkRows.map((c) => ({ kind: 'document_chunk', documentId: c.document_id, title: docTitles.get(c.document_id) ?? 'Document', chunkIndex: c.chunk_index, snippet: String(c.content).slice(0, 400), score: score(c.content) })),
      ...items.map((i) => ({ kind: 'knowledge_item', id: i.id, title: i.title, type: i.type, snippet: String(i.content).slice(0, 400), score: score(`${i.title} ${i.content}`) })),
    ].sort((a, b) => b.score - a.score).slice(0, 40);
    return reply.send({ results });
  });
}
