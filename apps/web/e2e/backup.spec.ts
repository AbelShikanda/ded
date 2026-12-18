import { test, expect } from '@playwright/test';
import { createUser, login, waitForServerTitle } from './helpers.js';

test('restores a JSON backup through Settings and syncs restored records to the server', async ({ page }) => {
  const user = await createUser('restore');
  await login(page, user);

  const title = `Restored entry ${Date.now()}`;
  const id = `ent_${Math.random().toString(36).slice(2, 12)}`;
  const now = new Date().toISOString();
  const backup = {
    format: 'digital-executive-diary-export',
    formatVersion: 1,
    exportedAt: now,
    user: { name: user.name, email: user.email },
    preferences: { theme: 'paper' },
    profile: { occupation: 'Restored Role' },
    data: {
      entries: [{
        id, createdAt: now, updatedAt: now, deletedAt: null,
        date: null, time: '09:00', title,
        contentHtml: '<p>Restored body</p>', contentText: 'Restored body', mode: 'rich', blocks: [],
        categories: ['Restored'], tags: [], people: [], status: 'draft', archived: false,
        privacy: { aiAccessible: false, kbEligible: false, shareable: false, restricted: false },
        knowledgeStatus: 'none', attachments: [], linkedTaskIds: [], linkedCommitmentIds: [], linkedGoalIds: [], wordCount: 2,
      }],
      tasks: [],
    },
  };

  await page.goto('/settings?tab=data');
  await expect(page.getByText('Restore from backup')).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'ded-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  });
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('ded-backup.json contains 1 record');
  await dialog.getByRole('button', { name: 'Restore 1 record' }).click();
  await expect(page.getByText('Restored 1 record from backup.')).toBeVisible({ timeout: 15_000 });

  await waitForServerTitle(user, 'entries', title);
  await page.goto('/inbox');
  const card = page.locator('.card').filter({ hasText: title });
  await expect(card).toBeVisible();
  await expect(card).toContainText('Restored body');
});
