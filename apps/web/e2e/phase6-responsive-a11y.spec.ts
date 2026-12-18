import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import path from 'node:path';
import { createUser, login } from './helpers.js';

const CORE_ROUTES = ['/', '/day', '/diary', '/inbox', '/calendar', '/tasks', '/commitments', '/goals', '/knowledge', '/intelligence', '/reports', '/search', '/shared', '/settings'];

async function expectAccessibleNoOverflow(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const blocking = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
  expect(blocking, `${label}: ${blocking.map((v) => `${v.id} (${v.nodes.length})`).join(', ')}`).toEqual([]);
  const width = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
  expect(width.scroll, `${label} horizontal overflow (${width.scroll} > ${width.inner})`).toBeLessThanOrEqual(width.inner);
}

test('all core views pass WCAG A/AA at desktop width without horizontal overflow', async ({ page }) => {
  const user = await createUser('phase6desktop');
  await login(page, user);
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const route of CORE_ROUTES) {
    await page.goto(route);
    await expect(page.locator('#main-content')).toBeVisible();
    await expectAccessibleNoOverflow(page, `desktop ${route}`);
  }

  await page.setViewportSize({ width: 820, height: 1180 });
  for (const route of ['/', '/diary', '/calendar', '/tasks', '/settings']) {
    await page.goto(route);
    await expect(page.locator('#main-content')).toBeVisible();
    await expectAccessibleNoOverflow(page, `tablet ${route}`);
  }
  await expect(page.locator('.mobile-nav')).toBeVisible();
  const tabletNavHeights = await page.locator('.mobile-nav a').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
  expect(Math.min(...tabletNavHeights)).toBeGreaterThanOrEqual(44);
});

test('mobile views pass WCAG A/AA, fit small screens and keep touch/modal/menu behavior usable', async ({ page }) => {
  const user = await createUser('phase6mobile');
  await login(page, user);
  await page.setViewportSize({ width: 360, height: 780 });
  for (const route of CORE_ROUTES) {
    await page.goto(route);
    await expect(page.locator('#main-content')).toBeVisible();
    await expectAccessibleNoOverflow(page, `mobile ${route}`);
  }

  await page.goto('/');
  await expect(page.locator('.sidebar')).toBeHidden();
  await expect(page.locator('.mobile-nav')).toBeVisible();
  const navHeights = await page.locator('.mobile-nav a').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
  expect(Math.min(...navHeights)).toBeGreaterThanOrEqual(44);

  const bell = page.locator('.topbar-actions .show-mobile button[aria-haspopup="true"]');
  await bell.click();
  const menu = bell.locator('..').locator('.menu');
  await expect(menu).toBeVisible();
  const menuBox = await menu.boundingBox();
  expect(menuBox).not.toBeNull();
  expect(menuBox!.x).toBeGreaterThanOrEqual(0);
  expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(360);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);

  await page.goto('/tasks');
  await page.getByRole('button', { name: 'New task' }).first().click();
  const modal = page.locator('.modal');
  await expect(modal).toBeVisible();
  const modalBox = await modal.boundingBox();
  expect(modalBox).not.toBeNull();
  expect(modalBox!.x).toBeGreaterThanOrEqual(0);
  expect(modalBox!.x + modalBox!.width).toBeLessThanOrEqual(360);
  await modal.getByRole('button', { name: 'Cancel' }).click();
  await expect(modal).toHaveCount(0);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await page.evaluate(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
  const duration = await page.evaluate(() => getComputedStyle(document.querySelector('.btn')!).transitionDuration);
  expect(parseFloat(duration)).toBeLessThan(0.001);
});

test('all five themes keep core views WCAG A/AA compliant', async ({ page }) => {
  const user = await createUser('phase6themes');
  await login(page, user);
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const theme of ['midnight', 'obsidian', 'executive', 'leather', 'paper']) {
    for (const route of ['/', '/diary', '/calendar']) {
      await page.goto(route);
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
      await expectAccessibleNoOverflow(page, `${theme} ${route}`);
    }
  }
});

test('production bundles stay within size budgets and route chunks load lazily', async ({ page }) => {
  const assetsDir = path.resolve('apps/web/dist/assets');
  const files = fs.readdirSync(assetsDir);
  const js = files.filter((f) => f.endsWith('.js')).map((f) => ({ file: f, size: fs.statSync(path.join(assetsDir, f)).size }));
  const css = files.filter((f) => f.endsWith('.css')).map((f) => ({ file: f, size: fs.statSync(path.join(assetsDir, f)).size }));
  const totalJs = js.reduce((sum, f) => sum + f.size, 0);
  const largestJs = Math.max(...js.map((f) => f.size));
  const largestCss = Math.max(...css.map((f) => f.size));
  expect(largestJs, `largest JS chunk ${(largestJs / 1024).toFixed(1)} KB`).toBeLessThan(300 * 1024);
  expect(totalJs, `total JS ${(totalJs / 1024).toFixed(1)} KB`).toBeLessThan(1600 * 1024);
  expect(largestCss, `largest CSS ${(largestCss / 1024).toFixed(1)} KB`).toBeLessThan(100 * 1024);

  const user = await createUser('phase6perf');
  await login(page, user);
  const loaded = () => page.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name));
  const initial = await loaded();
  expect(initial.some((url) => /\/assets\/KnowledgePage-[^/]+\.js/.test(url))).toBe(false);
  expect(initial.some((url) => /\/assets\/ReportsPage-[^/]+\.js/.test(url))).toBe(false);

  await page.goto('/knowledge');
  await expect(page.getByRole('heading', { name: 'Knowledgebase', level: 1 })).toBeVisible();
  expect((await loaded()).some((url) => /\/assets\/KnowledgePage-[^/]+\.js/.test(url))).toBe(true);
  await page.goto('/reports');
  await expect(page.getByRole('heading', { name: 'Reports', level: 1 })).toBeVisible();
  expect((await loaded()).some((url) => /\/assets\/ReportsPage-[^/]+\.js/.test(url))).toBe(true);

  const nav = await page.evaluate(() => {
    const entry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    return entry ? { dom: entry.domContentLoadedEventEnd, load: entry.loadEventEnd } : null;
  });
  expect(nav).not.toBeNull();
  expect(nav!.dom).toBeLessThan(6000);
});
