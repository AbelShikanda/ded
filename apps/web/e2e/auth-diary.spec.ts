import { test, expect } from '@playwright/test';
import { createDiaryEntry, createUser, login, waitForServerTitle } from './helpers.js';

test('user can sign in through the UI and persists a diary entry locally and on the server', async ({ page }) => {
  const user = await createUser('diary');
  await login(page, user);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('E2E');

  const title = `Board reflection ${Date.now()}`;
  const content = 'Today I protected a deep-work block and closed the follow-up loop.';
  await createDiaryEntry(page, title, content);
  await waitForServerTitle(user, 'entries', title);

  await page.reload();
  await expect(page.locator('.app-shell')).toBeVisible();
  await page.goto('/diary');
  await expect(page.locator('.entry-card').filter({ hasText: title })).toBeVisible();
  await expect(page.locator('.entry-card').filter({ hasText: title })).toContainText(content);
});

test('rejects an invalid password in the UI', async ({ page }) => {
  const user = await createUser('badlogin');
  await page.goto('/');
  await expect(page.locator('.mode-banner')).toContainText('Connected to server');
  await page.locator('#email').fill(user.email);
  await page.locator('#password').fill('WrongPassword123!');
  await page.getByRole('button', { name: 'Open diary' }).click();
  await expect(page.locator('.auth-error')).toContainText(/invalid|incorrect/i);
  await expect(page.locator('.app-shell')).toHaveCount(0);
});
