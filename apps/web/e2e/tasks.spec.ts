import { test, expect } from '@playwright/test';
import { createUser, login, pullAll, waitForServerRecord } from './helpers.js';

test('creating and completing a recurring task schedules the next occurrence', async ({ page }) => {
  const user = await createUser('tasks');
  await login(page, user);
  const title = `Weekly review ${Date.now()}`;

  await page.goto('/tasks');
  await page.getByRole('button', { name: 'New task' }).first().click();
  const modal = page.locator('.modal');
  await expect(modal).toBeVisible();
  await modal.locator('#task-title').fill(title);
  await modal.locator('#task-freq').selectOption('weekly');
  await modal.getByRole('button', { name: 'Create task' }).click();
  await expect(page.locator('.card').filter({ hasText: title })).toBeVisible();

  // Wait until the original task reaches the server before completing it.
  const original = await waitForServerRecord(user, 'tasks', (r) => r.data?.title === title && !r.deletedAt);
  expect(original.data.recurrence?.freq).toBe('weekly');

  await page.getByRole('checkbox', { name: `Mark ${title} complete` }).first().click();
  await expect(page.locator('.toast').filter({ hasText: 'next occurrence scheduled' })).toBeVisible();

  let records: any[] = [];
  let matching: any[] = [];
  await expect.poll(async () => {
    records = await pullAll(user);
    matching = records.filter((r) => r.entity === 'tasks' && r.data?.title === title && !r.deletedAt);
    return matching.length;
  }, { timeout: 15_000 }).toBe(2);

  const completed = matching.find((r) => r.data.status === 'completed');
  const next = matching.find((r) => r.data.status === 'not_started');
  expect(completed).toBeTruthy();
  expect(next).toBeTruthy();
  expect(next!.id).not.toBe(original.id);
  expect(next!.data.dueDate > original.data.dueDate || original.data.dueDate === null).toBeTruthy();
  expect(next!.data.recurrence?.freq).toBe('weekly');

  // The next open occurrence is visible in the UI.
  await expect(page.getByRole('button', { name: title, exact: true })).toBeVisible();
});
