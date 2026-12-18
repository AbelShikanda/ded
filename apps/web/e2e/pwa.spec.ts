import { test, expect } from '@playwright/test';
import { createDiaryEntry, createUser, login, waitForServerTitle } from './helpers.js';

test('production PWA is installable, registers a service worker, works offline and handles share target', async ({ page, context }) => {
  const user = await createUser('pwa');
  await login(page, user);
  const title = `Offline entry ${Date.now()}`;
  await createDiaryEntry(page, title, 'This entry should remain readable with no network.');
  await waitForServerTitle(user, 'entries', title);

  const swState = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return { scope: reg.scope, state: reg.active?.state, controller: Boolean(navigator.serviceWorker.controller) };
  });
  expect(swState.state).toBe('activated');
  expect(swState.scope).toBe('http://localhost:5173/');
  if (!swState.controller) await page.reload();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));

  const manifest = await page.evaluate(async () => {
    const href = document.querySelector('link[rel="manifest"]')?.getAttribute('href');
    const res = await fetch(href || '/manifest.webmanifest');
    return { href, ok: res.ok, data: await res.json() };
  });
  expect(manifest.href).toContain('manifest.webmanifest');
  expect(manifest.ok).toBe(true);
  expect(manifest.data).toMatchObject({ name: 'Digital Executive Diary', display: 'standalone', start_url: '/', scope: '/', id: '/' });
  expect(manifest.data.icons.length).toBeGreaterThanOrEqual(3);
  expect(manifest.data.shortcuts.map((s: any) => s.url)).toEqual(expect.arrayContaining(['/diary', '/day', '/inbox', '/tasks?new=1']));
  expect(manifest.data.screenshots.length).toBe(2);
  expect(manifest.data.share_target).toMatchObject({ action: '/inbox', method: 'GET' });

  const cacheState = await page.evaluate(async () => {
    const keys = await caches.keys();
    const cache = await caches.open(keys.find((k) => k.includes('precache')) || keys[0]);
    const requests = await cache.keys();
    return { keys, count: requests.length, hasIndex: requests.some((r) => new URL(r.url).pathname === '/index.html') };
  });
  expect(cacheState.keys.some((k) => k.includes('precache'))).toBe(true);
  expect(cacheState.hasIndex).toBe(true);
  expect(cacheState.count).toBeGreaterThan(50);

  await page.goto('/settings?tab=app');
  await expect(page.getByText('Installable app')).toBeVisible();
  await expect(page.locator('.pill').filter({ hasText: 'App shell cached for offline use' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('How offline mode works')).toBeVisible();

  await context.setOffline(true);
  await page.goto('/diary');
  await expect(page.locator('.app-shell')).toBeVisible();
  await expect(page.locator('.offline-banner')).toContainText('You’re offline');
  await expect(page.locator('.entry-card').filter({ hasText: title })).toBeVisible();
  await context.setOffline(false);
  await expect(page.locator('.offline-banner')).toHaveCount(0);

  // PWA share target lands in the Inbox as a captured draft.
  await page.goto('/inbox?title=Shared%20idea&text=Captured%20via%20web%20share');
  await expect(page.locator('.card').filter({ hasText: 'Shared idea' })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.card').filter({ hasText: 'Shared idea' })).toContainText('Captured via web share');

  // Run the installability audit last: in Chromium this CDP call can make navigator.onLine report
  // true after subsequent navigations even while network emulation stays offline.
  const cdp = await context.newCDPSession(page);
  const installability = await cdp.send('Page.getInstallabilityErrors');
  // Playwright contexts are incognito, which Chrome reports as the only installability blocker.
  const blockers = installability.installabilityErrors.filter((e: any) => e.errorId !== 'in-incognito');
  expect(blockers, JSON.stringify(blockers)).toEqual([]);
});
