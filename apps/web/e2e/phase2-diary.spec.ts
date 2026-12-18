import { test, expect, type Page } from '@playwright/test';
import { createUser, login, waitForServerRecord, waitForServerTitle } from './helpers.js';

async function openSidebarPage(page: Page, href: string, heading?: string) {
  await page.locator(`.sidebar-nav a[href="${href}"]`).click();
  if (heading) await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
  else await expect(page.locator('.paper')).toBeVisible();
}

test('diary page and entry edits autosave when navigating away before the debounce', async ({ page }) => {
  const user = await createUser('autosave');
  await login(page, user);
  const stamp = Date.now();
  const diaryTitle = `Unfinished page ${stamp}`;
  const journalBody = `Journal flushed on leave ${stamp}`;

  await page.goto('/diary');
  await page.getByLabel('Diary page title').fill(diaryTitle);
  await page.locator('.paper .rich-text').fill(journalBody);
  await expect(page.locator('.paper-head')).toContainText('Unsaved changes');

  await openSidebarPage(page, '/tasks', 'Tasks');
  await openSidebarPage(page, '/diary');
  await expect(page.getByLabel('Diary page title')).toHaveValue(diaryTitle);
  await expect(page.locator('.paper .rich-text')).toContainText(journalBody);

  const entryTitle = `Autosaved entry ${stamp}`;
  const entryBody = `Entry flushed on leave ${stamp}`;
  await page.getByRole('button', { name: 'New entry' }).first().click();
  const editor = page.locator('.entry-editor');
  await editor.locator('input[placeholder="Entry title"]').fill(entryTitle);
  await editor.locator('.rich-text').fill(entryBody);
  await expect(editor).toContainText('Unsaved changes');

  await openSidebarPage(page, '/tasks', 'Tasks');
  await openSidebarPage(page, '/diary');
  const card = page.locator('.entry-card').filter({ hasText: entryTitle });
  await expect(card).toBeVisible();
  await expect(card).toContainText(entryBody);
  await waitForServerTitle(user, 'entries', entryTitle);
  await waitForServerRecord(user, 'diary_dates', (r) => r.data?.title === diaryTitle);
});

test('entry version history snapshots content and restores an older version', async ({ page }) => {
  const user = await createUser('versions');
  await login(page, user);
  const stamp = Date.now();
  const title = `Versioned entry ${stamp}`;
  const original = `Original body ${stamp}`;
  const changed = `Changed body ${stamp}`;

  await page.goto('/diary');
  await page.getByRole('button', { name: 'New entry' }).first().click();
  const editor = page.locator('.entry-editor');
  await editor.locator('input[placeholder="Entry title"]').fill(title);
  await editor.locator('.rich-text').fill(original);
  await editor.getByRole('button', { name: 'Save entry' }).click();
  await editor.getByRole('button', { name: 'Save version' }).click();
  await expect(page.locator('.toast').filter({ hasText: 'Version 1 saved.' })).toBeVisible();

  await editor.locator('.rich-text').fill(changed);
  await editor.locator('button[title="Close editor"]').click();
  const card = page.locator('.entry-card').filter({ hasText: title });
  await expect(card).toBeVisible();
  await expect(card).toContainText(changed);

  await card.getByRole('button', { name: /Edit/ }).click();
  const reopened = page.locator('.entry-editor');
  await expect(reopened.locator('input[placeholder="Entry title"]')).toHaveValue(title);
  await expect(reopened.locator('.rich-text')).toContainText(changed);
  const historyButton = reopened.getByRole('button', { name: /History/ });
  await expect(historyButton).toContainText('(2)');
  await historyButton.click();

  const dialog = page.getByRole('dialog', { name: 'Entry history' });
  await expect(dialog).toBeVisible();
  const v2 = dialog.locator('.version-row').filter({ hasText: /\bv2\b/ });
  const v1 = dialog.locator('.version-row').filter({ hasText: /\bv1\b/ });
  await expect(v2).toContainText(changed);
  await expect(v1).toContainText(original);
  await v1.getByRole('button', { name: 'Restore' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(reopened.locator('.rich-text')).toContainText(original);

  await reopened.locator('button[title="Close editor"]').click();
  await expect(card).toContainText(original);
  await expect(card).not.toContainText(changed);
  await waitForServerRecord(user, 'entries', (r) => r.data?.title === title && r.data?.contentText === original);
});

test('block entries can be reordered by drag handle and found by search', async ({ page }) => {
  const user = await createUser('blocks');
  await login(page, user);
  const stamp = Date.now();
  const title = `Block notes ${stamp}`;
  const first = `First block alpha${stamp}`;
  const second = `Second block beta${stamp}`;
  const third = `Third block gamma${stamp}`;

  await page.goto('/diary');
  await page.getByRole('button', { name: 'New entry' }).first().click();
  const editor = page.locator('.entry-editor');
  await editor.locator('input[placeholder="Entry title"]').fill(title);
  await editor.getByRole('button', { name: 'Blocks', exact: true }).click();

  const addText = editor.getByRole('button', { name: 'Text', exact: true });
  await addText.click();
  await addText.click();
  await addText.click();
  const notes = editor.locator('textarea[placeholder="Write a note…"]');
  await expect(notes).toHaveCount(3);
  await notes.nth(0).fill(first);
  await notes.nth(1).fill(second);
  await notes.nth(2).fill(third);

  const items = editor.locator('.block-item');
  await items.nth(0).locator('.block-grip').dragTo(items.nth(2));
  await expect(editor.locator('[role="status"]')).toContainText('Text block moved to position 3 of 3.');
  await expect.poll(async () => notes.evaluateAll((els) => els.map((el) => (el as HTMLTextAreaElement).value))).toEqual([second, third, first]);

  await editor.getByRole('button', { name: 'Move Text block 1 down' }).click();
  await expect(editor.locator('[role="status"]')).toContainText('Text block moved to position 2 of 3.');
  await expect.poll(async () => notes.evaluateAll((els) => els.map((el) => (el as HTMLTextAreaElement).value))).toEqual([third, second, first]);

  await editor.getByRole('button', { name: 'Save entry' }).click();
  await editor.locator('button[title="Close editor"]').click();
  const card = page.locator('.entry-card').filter({ hasText: title });
  await expect(card).toBeVisible();
  await expect(card).toContainText(first);
  await waitForServerTitle(user, 'entries', title);

  await page.locator('.topbar-search input').fill(`gamma${stamp}`);
  await page.locator('.topbar-search input').press('Enter');
  await expect(page).toHaveURL(/\/search\?q=/);
  const result = page.locator('.search-result').filter({ hasText: title });
  await expect(result).toBeVisible();
  await expect(result).toContainText(third);
  await result.click();

  const reopened = page.locator('.entry-editor');
  await expect(reopened).toBeVisible();
  await expect(reopened.locator('input[placeholder="Entry title"]')).toHaveValue(title);
  const reopenedNotes = reopened.locator('textarea[placeholder="Write a note…"]');
  await expect.poll(async () => reopenedNotes.evaluateAll((els) => els.map((el) => (el as HTMLTextAreaElement).value))).toEqual([third, second, first]);
});
