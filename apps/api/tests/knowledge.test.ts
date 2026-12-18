import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createTestApp, h, nowIso, pushOps, registerUser, type TestCtx } from './helpers.js';

let ctx: TestCtx;
afterEach(async () => { if (ctx) await ctx.cleanup(); });

function buildMultipart(file: { name: string; mime: string; data: Buffer }, fields: Record<string, string>) {
  const boundary = `----dedtest${Date.now()}${Math.random().toString(16).slice(2)}`;
  const parts: Buffer[] = [];
  for (const [key, value] of Object.entries(fields)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`));
  }
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.mime}\r\n\r\n`));
  parts.push(file.data);
  parts.push(Buffer.from(`\r\n--${boundary}--\r\n`));
  return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}

async function upload(app: TestCtx, cookie: string, file: { name: string; mime: string; data: Buffer }, fields: Record<string, string> = {}) {
  const mp = buildMultipart(file, fields);
  return app.app.inject({
    method: 'POST', url: '/api/knowledge/documents',
    headers: h(cookie, { 'content-type': mp.contentType }), payload: mp.body,
  });
}

describe('knowledge documents and approval search', () => {
  it('uploads, extracts, chunks, searches, reprocesses and deletes a document with cleanup', async () => {
    ctx = await createTestApp();
    const u = await registerUser(ctx);
    const stamp = Date.now();
    const needle = `needle${stamp}`;
    const text = Array.from({ length: 30 }, (_, i) => `Section ${i + 1}: detailed notes for the quarterly brief. ${i === 29 ? needle : 'General context follows.'}`).join('\n\n');
    const res = await upload(ctx, u.cookie, { name: 'nested/brief.txt', mime: 'text/plain', data: Buffer.from(text) }, {
      title: 'Quarterly Brief', category: 'Research', tags: JSON.stringify(['alpha', 'q4']),
      privacy: JSON.stringify({ aiAccessible: true, kbEligible: true, shareable: false, restricted: false }),
    });
    expect(res.statusCode, res.body).toBe(201);
    const body = res.json();
    expect(body.version).toBe(1);
    const doc = body.document;
    expect(doc).toMatchObject({
      title: 'Quarterly Brief', filename: 'brief.txt', mimeType: 'text/plain', category: 'Research',
      processingStatus: 'ready', processingError: null, chunkCount: 2, storageKey: expect.any(String),
      tags: ['alpha', 'q4'], privacy: { aiAccessible: true, kbEligible: true, shareable: false, restricted: false },
    });
    expect(doc.textLength).toBe(text.trim().length);
    expect(doc.chunkCount).toBeGreaterThan(1);
    expect(doc.extractedText).toContain(needle);

    const storedFile = path.join(ctx.uploadDir, u.user.id, doc.storageKey);
    expect(fs.existsSync(storedFile)).toBe(true);

    const list = await ctx.app.inject({ method: 'GET', url: '/api/knowledge/documents', headers: h(u.cookie) });
    expect(list.statusCode).toBe(200);
    expect(list.json().documents).toHaveLength(1);
    expect(list.json().documents[0].extractedText).toBeUndefined();

    const detail = await ctx.app.inject({ method: 'GET', url: `/api/knowledge/documents/${doc.id}`, headers: h(u.cookie) });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().chunks).toHaveLength(doc.chunkCount);
    expect(detail.json().chunks.map((c: any) => c.content).join('\n')).toContain(needle);
    expect(detail.json().document.extractedText).toContain(needle);

    const search = await ctx.app.inject({ method: 'GET', url: `/api/knowledge/search?q=${needle}`, headers: h(u.cookie) });
    expect(search.statusCode).toBe(200);
    expect(search.json().results).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'document_chunk', documentId: doc.id })]));
    const noSearch = await ctx.app.inject({ method: 'GET', url: '/api/knowledge/search?q=x', headers: h(u.cookie) });
    expect(noSearch.json().results).toEqual([]);

    const reprocess = await ctx.app.inject({ method: 'POST', url: `/api/knowledge/documents/${doc.id}/reprocess`, headers: h(u.cookie), payload: {} });
    expect(reprocess.statusCode).toBe(200);
    expect(reprocess.json()).toMatchObject({ ok: true, processingStatus: 'ready', processingError: null });
    expect(reprocess.json().chunkCount).toBe(doc.chunkCount);

    const other = await registerUser(ctx);
    const hidden = await ctx.app.inject({ method: 'GET', url: `/api/knowledge/documents/${doc.id}`, headers: h(other.cookie) });
    expect(hidden.statusCode).toBe(404);
    const otherSearch = await ctx.app.inject({ method: 'GET', url: `/api/knowledge/search?q=${needle}`, headers: h(other.cookie) });
    expect(otherSearch.json().results).toEqual([]);

    const del = await ctx.app.inject({ method: 'DELETE', url: `/api/knowledge/documents/${doc.id}`, headers: h(u.cookie) });
    expect(del.statusCode).toBe(200);
    expect(fs.existsSync(storedFile)).toBe(false);
    expect(fs.readdirSync(path.join(ctx.uploadDir, u.user.id))).toHaveLength(0);
    const after = await ctx.app.inject({ method: 'GET', url: `/api/knowledge/documents/${doc.id}`, headers: h(u.cookie) });
    expect(after.statusCode).toBe(404);
    const chunks = ctx.db.prepare('SELECT COUNT(*) AS n FROM knowledge_chunks WHERE user_id = ? AND document_id = ?').get(u.user.id, doc.id) as any;
    expect(Number(chunks.n)).toBe(0);
    const files = ctx.db.prepare('SELECT COUNT(*) AS n FROM files WHERE user_id = ?').get(u.user.id) as any;
    expect(Number(files.n)).toBe(0);
  });

  it('marks empty extraction as failed, rejects unsupported formats and indexes knowledge items', async () => {
    ctx = await createTestApp();
    const u = await registerUser(ctx);
    const failed = await upload(ctx, u.cookie, { name: 'empty.txt', mime: 'text/plain', data: Buffer.from('   \n  ') }, { title: 'Empty note' });
    expect(failed.statusCode).toBe(201);
    expect(failed.json().document).toMatchObject({ processingStatus: 'failed', chunkCount: 0, textLength: 0, extractedText: '' });
    expect(failed.json().document.processingError).toMatch(/No extractable text/i);

    const unsupported = await upload(ctx, u.cookie, { name: 'malware.exe', mime: 'application/octet-stream', data: Buffer.from('MZ') });
    expect(unsupported.statusCode).toBe(400);
    expect(unsupported.json().error.code).toBe('unsupported_format');

    const now = nowIso();
    await pushOps(ctx, u.cookie, [{
      entity: 'knowledge_items', id: 'kbi_search', op: 'upsert', baseVersion: 0,
      data: {
        id: 'kbi_search', createdAt: now, updatedAt: now, deletedAt: null,
        type: 'note', title: 'Enterprise pricing guide', content: 'Packaging tiers for enterprise customers.', tags: ['pricing'],
        category: 'Sales', sourceEntryId: null, status: 'approved',
        privacy: { aiAccessible: true, kbEligible: true, shareable: false, restricted: false }, metadata: {},
      },
    }]);
    const search = await ctx.app.inject({ method: 'GET', url: '/api/knowledge/search?q=enterprise', headers: h(u.cookie) });
    expect(search.statusCode).toBe(200);
    expect(search.json().results).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'knowledge_item', id: 'kbi_search', title: 'Enterprise pricing guide' })]));

    const other = await registerUser(ctx);
    const otherSearch = await ctx.app.inject({ method: 'GET', url: '/api/knowledge/search?q=enterprise', headers: h(other.cookie) });
    expect(otherSearch.json().results).toEqual([]);
  });
});
