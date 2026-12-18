import { test, expect } from '@playwright/test';
import { createDiaryEntry, createUser, login, waitForServerTitle } from './helpers.js';

test('owner shares a diary entry via the UI, grantee comments, and owner revokes access', async ({ browser }) => {
  const owner = await createUser('owner');
  const grantee = await createUser('grantee');
  const title = `Client proposal ${Date.now()}`;

  const ownerContext = await browser.newContext();
  const ownerPage = await ownerContext.newPage();
  await login(ownerPage, owner);
  await createDiaryEntry(ownerPage, title, 'Proposal scope and next steps for the board.', { shareable: true });
  await waitForServerTitle(owner, 'entries', title);

  const card = ownerPage.locator('.entry-card').filter({ hasText: title });
  await card.getByRole('button', { name: /Share/ }).click();
  const dialog = ownerPage.locator('.modal');
  await expect(dialog).toContainText('Share');
  await expect(dialog.getByText('Not shared with anyone yet.')).toBeVisible();
  await dialog.locator('input[type="email"]').fill(grantee.email);
  await dialog.locator('select').selectOption('comment');
  await dialog.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(ownerPage.locator('.toast').filter({ hasText: 'Shared successfully.' })).toBeVisible();
  await expect(dialog).toContainText(grantee.email);
  await expect(dialog).toContainText('comment');
  await dialog.locator('button[aria-label="Close"]').click();

  const granteeContext = await browser.newContext();
  const granteePage = await granteeContext.newPage();
  await login(granteePage, grantee);
  await granteePage.goto('/shared');
  await expect(granteePage.locator('.card').filter({ hasText: title })).toBeVisible();
  await granteePage.locator('.card').filter({ hasText: title }).click();
  const sharedDialog = granteePage.locator('.modal');
  await expect(sharedDialog).toContainText('Proposal scope and next steps for the board.');
  await sharedDialog.getByLabel('Comment').fill('Looks strong — I approve the scope.');
  await sharedDialog.getByRole('button', { name: 'Post' }).click();
  await expect(sharedDialog).toContainText('Looks strong — I approve the scope.');
  await sharedDialog.locator('button[aria-label="Close"]').click();

  await ownerPage.goto('/shared');
  await ownerPage.getByRole('button', { name: /Shared by me/ }).click();
  const granted = ownerPage.locator('.card').filter({ hasText: title });
  await expect(granted).toBeVisible();
  await expect(granted).toContainText(grantee.email);
  await granted.getByRole('button', { name: 'Revoke' }).click();
  await ownerPage.locator('.modal').getByRole('button', { name: 'Revoke access' }).click();
  await expect(ownerPage.locator('.toast').filter({ hasText: 'Sharing revoked.' })).toBeVisible();
  await expect(granted).toHaveCount(0);

  await granteePage.reload();
  await expect(granteePage.locator('.card').filter({ hasText: title })).toHaveCount(0);
  await granteeContext.close();
  await ownerContext.close();
});
