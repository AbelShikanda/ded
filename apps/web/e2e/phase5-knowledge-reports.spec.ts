import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import { createUser, login, pullAll, waitForServerRecord } from './helpers.js';

test('a proposed block entry is approved into the Knowledgebase only once', async ({ page }) => {
  const user = await createUser('knowledge');
  await login(page, user);
  const stamp = Date.now();
  const title = `Knowledge proposal ${stamp}`;
  const blockBody = `Approved block insight ${stamp}`;

  await page.goto('/diary');
  await page.getByRole('button', { name: 'New entry' }).first().click();
  const editor = page.locator('.entry-editor');
  await editor.locator('input[placeholder="Entry title"]').fill(title);
  await editor.getByRole('button', { name: 'Blocks', exact: true }).click();
  await editor.getByRole('button', { name: 'Text', exact: true }).click();
  await editor.locator('textarea[placeholder="Write a note…"]').fill(blockBody);
  await editor.getByRole('button', { name: /Privacy & AI/ }).click();
  await editor.getByRole('checkbox', { name: 'Knowledgebase-eligible' }).check();
  await editor.getByRole('button', { name: 'Propose to Knowledgebase' }).click();
  await editor.getByRole('button', { name: 'Save entry' }).click();
  await editor.locator('button[title="Close editor"]').click();
  await expect(page.locator('.entry-card').filter({ hasText: title })).toContainText('KB review');

  await page.goto('/knowledge');
  await page.getByRole('button', { name: /Review queue/ }).click();
  const pending = page.locator('.card .card').filter({ hasText: title });
  await expect(pending).toContainText(blockBody);
  const approve = pending.getByRole('button', { name: 'Approve' });
  await approve.evaluate((el) => { const button = el as HTMLButtonElement; button.click(); button.click(); });
  await expect(page.locator('.toast').filter({ hasText: 'Entry approved and added to the Knowledgebase.' })).toBeVisible();

  await page.getByRole('button', { name: /Knowledge items/ }).click();
  const itemCard = page.locator('.card').filter({ hasText: title });
  await expect(itemCard).toContainText(blockBody);
  await expect(itemCard).toContainText('Approved');

  const serverItem = await waitForServerRecord(user, 'knowledge_items', (r) => r.data?.title === title && !r.deletedAt);
  expect(serverItem.data).toMatchObject({ status: 'approved', sourceEntryId: expect.any(String) });
  expect(serverItem.data.content).toContain(blockBody);
  expect(serverItem.data.privacy).toMatchObject({ kbEligible: true, restricted: false });
  const serverEntry = await waitForServerRecord(user, 'entries', (r) => r.data?.title === title && !r.deletedAt);
  expect(serverEntry.data.knowledgeStatus).toBe('approved');
  const all = await pullAll(user);
  expect(all.filter((r) => r.entity === 'knowledge_items' && r.data?.title === title && !r.deletedAt)).toHaveLength(1);
});

test('uploaded document extraction survives refresh, view and device search', async ({ page }) => {
  const user = await createUser('documents');
  await login(page, user);
  const stamp = Date.now();
  const token = `docneedle${stamp}`;
  const filename = `brief-${stamp}.txt`;
  const title = `Research brief ${stamp}`;
  const content = `Document processing regression ${stamp}.\n\n${'Detailed context for extraction and chunking. '.repeat(12)}\n\nUnique token at the end: ${token}`;

  await page.goto('/knowledge');
  await page.getByRole('button', { name: /Documents/ }).click();
  await page.locator('input[type="file"][accept*=".pdf"]').setInputFiles({ name: filename, mimeType: 'text/plain', buffer: Buffer.from(content) });
  const uploadModal = page.locator('.modal');
  await expect(uploadModal).toContainText(filename);
  await uploadModal.locator('#doc-title').fill(title);
  await uploadModal.getByRole('button', { name: 'Upload document' }).click();
  await expect(page.locator('.toast').filter({ hasText: 'Document uploaded and processed.' })).toBeVisible();
  const card = page.locator('.card').filter({ hasText: filename });
  await expect(card).toContainText('Ready');
  await expect(card).toContainText(title);

  await Promise.all([
    page.waitForResponse((res) => res.url().includes('/api/knowledge/documents') && res.request().method() === 'GET' && res.ok()),
    page.getByRole('button', { name: /Refresh/ }).click(),
  ]);
  const search = page.getByLabel('Search knowledgebase');
  await search.fill(token);
  await expect(page.locator('.card').filter({ hasText: filename })).toBeVisible();
  await search.fill('');

  await page.locator('.card').filter({ hasText: filename }).getByRole('button', { name: /View/ }).click();
  const viewModal = page.locator('.modal');
  await expect(viewModal).toContainText(token);
  await page.keyboard.press('Escape');

  const stored = await waitForServerRecord(user, 'knowledge_documents', (r) => r.data?.filename === filename && r.data?.processingStatus === 'ready' && !r.deletedAt);
  expect(stored.data.extractedText).toContain(token);
  expect(stored.data.chunkCount).toBeGreaterThan(0);
});

test('generated reports persist and export Markdown, HTML and DOCX without duplicate titles', async ({ page }) => {
  const user = await createUser('reports');
  await login(page, user);
  const stamp = Date.now();
  const title = `Weekly export ${stamp}`;

  await page.goto('/reports');
  await page.getByRole('button', { name: 'Generate report' }).first().click();
  const generateModal = page.locator('.modal');
  await generateModal.locator('#rep-title').fill(title);
  await generateModal.getByRole('button', { name: 'Generate report' }).click();
  await expect(generateModal).toContainText('Preview — saved to Reports');
  await expect(generateModal).toContainText(title);
  await generateModal.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.toast').filter({ hasText: `Report “${title}” saved.` })).toBeVisible();

  const card = page.locator('.card').filter({ hasText: title });
  await expect(card).toBeVisible();
  const stored = await waitForServerRecord(user, 'reports', (r) => r.data?.title === title && !r.deletedAt);
  expect(stored.data).toMatchObject({ kind: 'weekly_review', generatedBy: 'deterministic', privacy: { aiAccessible: false } });

  const [mdDownload] = await Promise.all([
    page.waitForEvent('download'),
    card.getByRole('button', { name: 'MD', exact: true }).click(),
  ]);
  expect(mdDownload.suggestedFilename()).toMatch(/\.md$/);
  const md = await fs.readFile(await mdDownload.path(), 'utf8');
  expect(md.startsWith(`# ${title}\n`)).toBe(true);
  expect((md.match(new RegExp(`^# ${title}$`, 'gm')) ?? []).length).toBe(1);
  expect(md).toContain('**Period:**');

  await card.getByRole('button', { name: /Open/ }).click();
  const viewModal = page.locator('.modal');
  await expect(viewModal).toContainText(title);

  const [htmlDownload] = await Promise.all([
    page.waitForEvent('download'),
    viewModal.getByRole('button', { name: 'HTML', exact: true }).click(),
  ]);
  expect(htmlDownload.suggestedFilename()).toMatch(/\.html$/);
  const html = await fs.readFile(await htmlDownload.path(), 'utf8');
  expect(html).toContain(`<h1>${title}</h1>`);
  expect(html).toContain('font-family:Georgia');

  const [docxDownload] = await Promise.all([
    page.waitForEvent('download'),
    viewModal.getByRole('button', { name: 'DOCX', exact: true }).click(),
  ]);
  expect(docxDownload.suggestedFilename()).toMatch(/\.docx$/);
  const docx = await fs.readFile(await docxDownload.path());
  expect(docx.length).toBeGreaterThan(1000);
  expect(docx.subarray(0, 2).toString('utf8')).toBe('PK');
});
