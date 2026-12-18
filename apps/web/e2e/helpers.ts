import { expect, request, type APIRequestContext, type Page } from '@playwright/test';

export const API_URL = process.env.E2E_API_URL || 'http://localhost:8400';
export const WEB_URL = process.env.E2E_WEB_URL || 'http://localhost:5173';
export const PASSWORD = 'Executive#2026!';

export interface E2EUser {
  name: string;
  email: string;
  password: string;
  api: APIRequestContext;
}

export async function createUser(prefix = 'e2e'): Promise<E2EUser> {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const email = `${prefix}-${stamp}@example.com`;
  const name = `E2E ${prefix} ${stamp.slice(-4)}`;
  const api = await request.newContext({
    baseURL: API_URL,
    extraHTTPHeaders: { 'x-requested-with': 'ded-web', origin: WEB_URL, 'content-type': 'application/json' },
  });
  const reg = await api.post('/api/auth/register', { data: { name, email, password: PASSWORD, deviceName: 'Playwright E2E', deviceType: 'desktop' } });
  expect(reg.status(), await reg.text()).toBe(201);
  const body = await reg.json();
  if (body.devVerifyToken) {
    const verify = await api.post('/api/auth/verify-email', { data: { token: body.devVerifyToken } });
    expect(verify.ok(), await verify.text()).toBeTruthy();
  }
  return { name, email, password: PASSWORD, api };
}

export async function login(page: Page, user: { email: string; password: string }) {
  await page.goto('/');
  await expect(page.locator('.mode-banner')).toContainText('Connected to server');
  await page.locator('#email').fill(user.email);
  await page.locator('#password').fill(user.password);
  await page.getByRole('button', { name: 'Open diary' }).click();
  await expect(page.locator('.app-shell')).toBeVisible();
}

export async function pullAll(user: E2EUser): Promise<any[]> {
  const byId = new Map<string, any>();
  let cursor = 0;
  for (let page = 0; page < 50; page++) {
    const res = await user.api.get(`/api/sync/pull?cursor=${cursor}&limit=300`);
    expect(res.ok(), await res.text()).toBeTruthy();
    const body = await res.json();
    for (const rec of body.records) {
      const key = `${rec.entity}:${rec.id}`;
      const existing = byId.get(key);
      if (!existing || rec.version > existing.version) byId.set(key, rec);
    }
    cursor = body.cursor;
    if (!body.hasMore) break;
  }
  return [...byId.values()];
}

export async function waitForServerRecord(user: E2EUser, entity: string, predicate: (rec: any) => boolean, timeout = 15_000): Promise<any> {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const records = await pullAll(user);
    const found = records.find((r) => r.entity === entity && predicate(r));
    if (found) return found;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for server ${entity} record`);
}

export async function waitForServerTitle(user: E2EUser, entity: string, title: string, timeout = 15_000): Promise<any> {
  return waitForServerRecord(user, entity, (r) => r.data?.title === title && !r.deletedAt, timeout);
}

export async function pushServerUpdate(user: E2EUser, rec: any, patch: Record<string, unknown>) {
  const now = new Date().toISOString();
  const res = await user.api.post('/api/sync/push', {
    data: { ops: [{ entity: rec.entity, id: rec.id, op: 'upsert', baseVersion: rec.version, data: { ...rec.data, ...patch, updatedAt: now } }] },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  const body = await res.json();
  expect(body.applied, JSON.stringify(body)).toHaveLength(1);
  return body.applied[0];
}

export async function createDiaryEntry(page: Page, title: string, content: string, opts: { shareable?: boolean } = {}) {
  await page.goto('/diary');
  await page.getByRole('button', { name: 'New entry' }).first().click();
  const editor = page.locator('.entry-editor');
  await expect(editor).toBeVisible();
  await editor.locator('input[placeholder="Entry title"]').fill(title);
  await editor.locator('.rich-text').fill(content);
  if (opts.shareable) {
    await editor.getByRole('button', { name: /Privacy & AI/ }).click();
    await editor.getByRole('checkbox', { name: 'Shareable' }).check();
  }
  await editor.getByRole('button', { name: 'Save entry' }).click();
  await editor.locator('button[title="Close editor"]').click();
  await expect(page.locator('.entry-card').filter({ hasText: title })).toBeVisible();
}
