import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createUser, login } from './helpers.js';

async function expectAccessible(page: import('@playwright/test').Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const blocking = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
  expect(blocking, `${label}: ${blocking.map((v) => `${v.id} (${v.nodes.length})`).join(', ')}`).toEqual([]);
}

test('login page and core authenticated views pass automated WCAG A/AA checks', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.mode-banner')).toContainText('Connected to server');
  await expectAccessible(page, 'login');

  const user = await createUser('a11y');
  await login(page, user);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main-content')).toBeFocused();
  await expectAccessible(page, 'home');
  await page.goto('/diary');
  await expect(page.locator('.page-title')).toBeVisible();
  await expectAccessible(page, 'diary');
  await page.goto('/settings?tab=app');
  await expect(page.getByText('Installable app')).toBeVisible();
  await expectAccessible(page, 'settings');
});
