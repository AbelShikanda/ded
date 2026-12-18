import { test, expect } from '@playwright/test';
import { createDiaryEntry, createUser, login, pullAll, waitForServerRecord } from './helpers.js';

async function configureProvider(user: Awaited<ReturnType<typeof createUser>>) {
  const res = await user.api.post('/api/ai/providers', {
    data: { provider: 'openai', label: 'Mock Provider', model: 'gpt-test', apiKey: 'sk-test-e2e' },
  });
  expect(res.status(), await res.text()).toBe(201);
}

test('AI disabled falls back to on-device local search without calling chat', async ({ page }) => {
  const user = await createUser('aidisabled');
  await login(page, user);
  const stamp = Date.now();
  const token = `offlinefallback${stamp}`;
  const title = `Disabled AI note ${token}`;
  await createDiaryEntry(page, title, `Local searchable content ${token}`);

  const res = await user.api.put('/api/account/preferences', { data: { preferences: { ai: { enabled: false } } } });
  expect(res.status(), await res.text()).toBe(200);
  await page.goto('/');
  await expect(page.locator('.ai-disabled-note')).toContainText(/AI is switched off/i);

  let chatCalls = 0;
  page.on('request', (req) => { if (req.url().includes('/api/ai/chat')) chatCalls += 1; });
  await page.getByLabel('Message your assistant').fill(token);
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText(`Local search results for “${token}”`)).toBeVisible();
  const result = page.locator('.mini-entry').filter({ hasText: title });
  await expect(result).toBeVisible();
  await expect(result).toContainText(token);
  expect(chatCalls).toBe(0);
});

test('provider failure is shown inline and the conversation can recover', async ({ page }) => {
  const user = await createUser('aifailure');
  await configureProvider(user);
  await login(page, user);
  await expect(page.getByLabel('Message your assistant')).toHaveAttribute('placeholder', /Ask your assistant/);
  await expect(page.locator('.ai-disabled-note')).toHaveCount(0);
  const stamp = Date.now();
  const first = `Provider failure check ${stamp}`;

  await page.route('**/api/ai/chat', (route) => route.fulfill({
    status: 502,
    contentType: 'application/json',
    body: JSON.stringify({ error: { code: 'provider_unavailable', message: 'AI provider request failed. Primary unreachable.' } }),
  }));
  await page.getByLabel('Message your assistant').fill(first);
  await page.getByRole('button', { name: 'Send' }).click();
  const chat = page.locator('.chat');
  await expect(chat).toContainText(first);
  await expect(chat).toContainText('The assistant could not complete this request.');
  await expect(chat).toContainText('AI provider request failed. Primary unreachable.');
  await expect(chat).toContainText('Your message was saved.');

  await page.unroute('**/api/ai/chat');
  await page.route('**/api/ai/chat', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ content: `Recovered reply ${stamp}`, sources: [], actions: [], provider: 'openai', providerLabel: 'Mock Provider', model: 'gpt-test', usage: { inputTokens: 8, outputTokens: 4 } }),
  }));
  await page.getByLabel('Message your assistant').fill('Please try again');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(chat).toContainText(`Recovered reply ${stamp}`);
  await expect(page.getByLabel('Message your assistant')).toHaveValue('');
});

test('AI actions stay inert until confirmed, persist state, and confirm only once', async ({ page }) => {
  const user = await createUser('aiactions');
  await configureProvider(user);
  await login(page, user);
  const stamp = Date.now();
  const prompt = `Please propose these next steps ${stamp}`;
  const taskTitle = `Confirmed AI task ${stamp}`;
  const commitmentDescription = `Dismissed AI commitment ${stamp}`;
  const taskActionId = `act_task_${stamp}`;
  const commitmentActionId = `act_commit_${stamp}`;
  const actions = [
    { id: taskActionId, type: 'create_task', summary: `Create task: ${taskTitle}`, params: { title: taskTitle, priority: 'high' }, needsConfirmation: true },
    { id: commitmentActionId, type: 'create_commitment', summary: `Record commitment: ${commitmentDescription}`, params: { description: commitmentDescription, person: 'Maya' }, needsConfirmation: true },
  ];

  await page.route('**/api/ai/chat', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      content: 'I can propose those actions for your confirmation.', actions, sources: [], provider: 'openai', providerLabel: 'Mock Provider', model: 'gpt-test',
      usage: { inputTokens: 12, outputTokens: 6 },
    }),
  }));
  await page.getByLabel('Message your assistant').fill(prompt);
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.locator('.action-card')).toHaveCount(2);
  await expect(page.locator('.action-card').first()).toContainText('nothing happens until you confirm');

  let serverRecords = await pullAll(user);
  expect(serverRecords.filter((r) => r.entity === 'tasks' && r.data?.title === taskTitle)).toHaveLength(0);
  expect(serverRecords.filter((r) => r.entity === 'commitments' && r.data?.description === commitmentDescription)).toHaveLength(0);

  const commitmentCard = page.locator('.action-card').filter({ hasText: commitmentDescription });
  await commitmentCard.getByRole('button', { name: 'Dismiss' }).click();
  await expect(commitmentCard).toContainText('Dismissed — no changes were made.');
  await expect(commitmentCard.getByRole('button', { name: 'Confirm' })).toHaveCount(0);

  const taskCard = page.locator('.action-card').filter({ hasText: taskTitle });
  const confirm = taskCard.getByRole('button', { name: 'Confirm' });
  await confirm.evaluate((el) => { const button = el as HTMLButtonElement; button.click(); button.click(); });
  await expect(taskCard).toContainText(`Task “${taskTitle}” created`);
  await expect(taskCard.getByRole('button', { name: 'Confirm' })).toHaveCount(0);

  await waitForServerRecord(user, 'tasks', (r) => r.data?.title === taskTitle && !r.deletedAt);
  await waitForServerRecord(user, 'ai_messages', (r) => r.data?.role === 'assistant'
    && (r.data?.actions ?? []).some((a: any) => a.id === taskActionId && a.status === 'confirmed')
    && (r.data?.actions ?? []).some((a: any) => a.id === commitmentActionId && a.status === 'dismissed'));

  await expect.poll(async () => {
    const records = await pullAll(user);
    return records.filter((r) => r.entity === 'tasks' && r.data?.title === taskTitle && !r.deletedAt).length;
  }, { timeout: 15_000 }).toBe(1);
  serverRecords = await pullAll(user);
  expect(serverRecords.filter((r) => r.entity === 'commitments' && r.data?.description === commitmentDescription)).toHaveLength(0);

  await page.reload();
  await expect(page.locator('.app-shell')).toBeVisible();
  const conversation = page.locator('.mini-entry').filter({ hasText: prompt.slice(0, 30) });
  await expect(conversation).toBeVisible();
  await conversation.click();
  const restoredTask = page.locator('.action-card').filter({ hasText: taskTitle });
  await expect(restoredTask).toContainText(`Task “${taskTitle}” created`);
  await expect(restoredTask.getByRole('button', { name: 'Confirm' })).toHaveCount(0);
  const restoredCommitment = page.locator('.action-card').filter({ hasText: commitmentDescription });
  await expect(restoredCommitment).toContainText('Dismissed — no changes were made.');
  await expect(restoredCommitment.getByRole('button', { name: 'Confirm' })).toHaveCount(0);
});
