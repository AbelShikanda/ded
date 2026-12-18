import { test, expect } from '@playwright/test';
import { createDiaryEntry, createUser, login, pullAll, pushServerUpdate, waitForServerRecord, waitForServerTitle } from './helpers.js';

test('offline edits conflicting with another device surface a resolvable conflict', async ({ page, context }) => {
  const user = await createUser('conflict');
  await login(page, user);
  const originalTitle = `Conflict original ${Date.now()}`;
  const localTitle = `${originalTitle} — local edit`;
  const serverTitle = `${originalTitle} — server edit`;
  await createDiaryEntry(page, originalTitle, 'Original body for conflict testing.');
  const base = await waitForServerTitle(user, 'entries', originalTitle);

  // Edit locally while offline so the queued push keeps the old base version.
  await context.setOffline(true);
  await expect(page.locator('.offline-banner')).toBeVisible();
  const card = page.locator('.entry-card').filter({ hasText: originalTitle });
  await card.getByRole('button', { name: 'Edit' }).click();
  const editor = page.locator('.entry-editor');
  await editor.locator('input[placeholder="Entry title"]').fill(localTitle);
  await editor.getByRole('button', { name: 'Save entry' }).click();
  await editor.locator('button[title="Close editor"]').click();
  await expect(page.locator('.entry-card').filter({ hasText: localTitle })).toBeVisible();

  // Another device updates the same record on the server.
  await pushServerUpdate(user, base, { title: serverTitle });
  const serverRecord = await waitForServerRecord(user, 'entries', (r) => r.id === base.id && r.version === 2);
  expect(serverRecord.data.title).toBe(serverTitle);

  // Reconnect and sync: the stale local edit must become a visible conflict.
  await context.setOffline(false);
  await expect(page.locator('.offline-banner')).toHaveCount(0);
  await page.goto('/settings?tab=sync');
  const syncButton = page.getByRole('button', { name: 'Sync now' });
  await expect(syncButton).toBeEnabled();
  await syncButton.click();
  await expect(page.getByRole('button', { name: 'Keep both' })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('pre').filter({ hasText: localTitle })).toBeVisible();
  await expect(page.locator('pre').filter({ hasText: serverTitle })).toBeVisible();
  await expect(page.locator('.card').filter({ has: page.getByRole('button', { name: 'Keep both' }) }).last()).toContainText(base.id);

  await page.getByRole('button', { name: 'Keep both' }).click();
  await expect(page.locator('.toast').filter({ hasText: 'Saved both versions.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Keep both' })).toHaveCount(0);

  await expect.poll(async () => {
    const records = (await pullAll(user)).filter((r) => r.entity === 'entries' && !r.deletedAt);
    return records.filter((r) => r.data?.title === serverTitle || r.data?.title === localTitle).length;
  }, { timeout: 15_000 }).toBe(2);
});
