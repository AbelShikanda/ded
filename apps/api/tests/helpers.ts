import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { openDatabase, type DB } from '../src/db/index.js';
import type { AppConfig } from '../src/config.js';

export interface TestCtx {
  app: FastifyInstance;
  db: DB;
  config: AppConfig;
  uploadDir: string;
  cleanup: () => Promise<void>;
}

export async function createTestApp(): Promise<TestCtx> {
  const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ded-test-'));
  const config: AppConfig = {
    env: 'test', port: 0, host: '127.0.0.1', dbPath: ':memory:', uploadDir,
    webOrigins: ['http://localhost:5173'], appUrl: 'http://localhost:5173', cookieSecure: false, appSecret: Buffer.alloc(32, 7),
    exposeDevTokens: true, sessionTtlDays: 30, maxUploadBytes: 5 * 1024 * 1024,
  };
  const db = openDatabase(':memory:');
  const app = await buildApp({ db, config });
  await app.ready();
  return {
    app, db, config, uploadDir,
    cleanup: async () => {
      await app.close();
      db.close();
      fs.rmSync(uploadDir, { recursive: true, force: true });
    },
  };
}

export function h(cookie?: string, extra: Record<string, string> = {}) {
  const headers: Record<string, string> = { 'x-requested-with': 'ded-web', ...extra };
  if (cookie) headers.cookie = cookie;
  return headers;
}

export function getCookie(res: any): string {
  const set = res.headers['set-cookie'];
  const raw = Array.isArray(set) ? set[0] : set;
  return String(raw ?? '').split(';')[0];
}

let counter = 0;
export async function registerUser(ctx: TestCtx, overrides: { name?: string; email?: string; password?: string } = {}) {
  counter += 1;
  const email = overrides.email ?? `user${counter}.${Date.now()}@example.com`;
  const password = overrides.password ?? 'StrongPass123!';
  const res = await ctx.app.inject({
    method: 'POST', url: '/api/auth/register', headers: h(),
    payload: { name: overrides.name ?? 'Test User', email, password, deviceName: 'Test device' },
  });
  if (res.statusCode !== 201) throw new Error(`register failed: ${res.statusCode} ${res.body}`);
  const body = res.json();
  return { email, password, cookie: getCookie(res), user: body.user, devVerifyToken: body.devVerifyToken as string | undefined };
}

export function nowIso() { return new Date().toISOString(); }

export function makeEntry(id: string, overrides: Record<string, unknown> = {}) {
  const now = nowIso();
  return {
    id, createdAt: now, updatedAt: now, deletedAt: null,
    date: '2026-12-18', time: null, title: 'Entry title', contentHtml: '<p>Entry body about alpha project</p>',
    contentText: 'Entry body about alpha project', mode: 'rich', blocks: [], categories: ['work'], tags: ['alpha'],
    people: [], status: 'published', archived: false,
    privacy: { aiAccessible: true, kbEligible: false, shareable: false, restricted: false },
    knowledgeStatus: 'none', attachments: [], linkedTaskIds: [], linkedCommitmentIds: [], linkedGoalIds: [], wordCount: 5,
    ...overrides,
  };
}

export function makeTask(id: string, overrides: Record<string, unknown> = {}) {
  const now = nowIso();
  return {
    id, createdAt: now, updatedAt: now, deletedAt: null, title: 'Task title', description: '',
    dueDate: '2026-12-20', dueTime: null, priority: 'high', status: 'not_started', category: '', tags: [],
    subtasks: [], attachments: [], entryId: null, goalId: null, recurrence: null, completedAt: null, history: [],
    ...overrides,
  };
}

export async function pushOps(ctx: TestCtx, cookie: string, ops: unknown[]) {
  const res = await ctx.app.inject({ method: 'POST', url: '/api/sync/push', headers: h(cookie), payload: { ops } });
  if (res.statusCode !== 200) throw new Error(`push failed: ${res.statusCode} ${res.body}`);
  return res.json();
}
