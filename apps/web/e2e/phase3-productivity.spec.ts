import { test, expect } from '@playwright/test';
import { createUser, login, pullAll, waitForServerRecord } from './helpers.js';

function dateAfter(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

test('a due reminder appears in the bell and can be read and dismissed', async ({ page }) => {
  const user = await createUser('notify');
  await login(page, user);
  const stamp = Date.now();
  const title = `Due nudge ${stamp}`;
  const note = `Check the follow-ups ${stamp}`;

  await page.goto('/settings?tab=reminders');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'New reminder' }).click();
  const modal = page.locator('.modal');
  await modal.locator('#rem-title').fill(title);
  await modal.locator('#rem-when').fill('2026-01-01T09:00');
  await modal.locator('#rem-note').fill(note);
  await modal.getByRole('button', { name: 'Create reminder' }).click();
  await expect(page.locator('.card').filter({ hasText: title })).toBeVisible();

  // Reloading starts the local scheduler immediately and delivers the overdue reminder.
  await page.reload();
  await expect(page.locator('.app-shell')).toBeVisible();
  const bell = page.locator('.topbar-actions .hide-mobile button[aria-label^="Notifications"]');
  await expect(bell).toHaveAttribute('aria-label', /1 unread/, { timeout: 15_000 });
  await bell.click();
  const menu = bell.locator('..').locator('.menu');
  await expect(menu).toBeVisible();
  await expect(menu).toContainText(title);
  await expect(menu).toContainText(note);

  await menu.getByRole('button', { name: `Mark ${title} read` }).click();
  await expect(bell).toHaveAttribute('aria-label', 'Notifications');
  await menu.getByRole('button', { name: `Dismiss ${title}` }).click();
  await expect(menu).not.toContainText(title);
  await expect(menu).toContainText(/caught up/i);
});

test('creating a task from a commitment links both records', async ({ page }) => {
  const user = await createUser('commit');
  await login(page, user);
  const stamp = Date.now();
  const description = `Send revised proposal ${stamp}`;
  const due = dateAfter(2);

  await page.goto('/commitments');
  await expect(page.getByRole('heading', { name: 'Commitment Tracker', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'New commitment' }).click();
  const modal = page.locator('.modal');
  await modal.locator('#cmt-desc').fill(description);
  await modal.locator('#cmt-person').fill('Maya');
  await modal.locator('#cmt-org').fill('Acme');
  await modal.locator('#cmt-expected').fill(due);
  await modal.getByRole('button', { name: 'Save commitment' }).click();

  const card = page.locator('.card').filter({ hasText: description });
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Task', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tasks', level: 1 })).toBeVisible();
  const taskTitle = `Deliver: ${description}`;
  const taskCard = page.locator('.card').filter({ hasText: taskTitle });
  await expect(taskCard).toBeVisible();
  await expect(taskCard).toContainText('Maya · Acme');
  await expect(taskCard).toContainText(due);

  await page.goto('/commitments');
  const linked = page.locator('.card').filter({ hasText: description });
  await expect(linked).toContainText('1 linked task');

  const serverTask = await waitForServerRecord(user, 'tasks', (r) => r.data?.title === taskTitle && !r.deletedAt);
  expect(serverTask.data.goalId).toBeNull();
  const serverCommitment = await waitForServerRecord(user, 'commitments', (r) => r.data?.description === description && !r.deletedAt);
  expect(serverCommitment.data.taskIds).toContain(serverTask.id);
});

test('milestone progress updates and Add task prefills the linked goal', async ({ page }) => {
  const user = await createUser('goals');
  await login(page, user);
  const stamp = Date.now();
  const goalTitle = `Launch readiness ${stamp}`;
  const taskTitle = `Draft launch checklist ${stamp}`;

  await page.goto('/goals');
  await expect(page.getByRole('heading', { name: 'Goals', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'New goal' }).click();
  const modal = page.locator('.modal');
  await modal.locator('#goal-title').fill(goalTitle);
  await modal.getByRole('button', { name: 'Add milestone' }).click();
  await modal.locator('input[placeholder="Milestone"]').fill('Finish launch checklist');
  await modal.getByRole('button', { name: 'Create goal' }).click();

  const card = page.locator('.card').filter({ hasText: goalTitle });
  await expect(card).toBeVisible();
  await expect(card).toContainText('0%');
  await card.getByRole('checkbox').first().click();
  await expect(card).toContainText('100%');
  await expect(card.getByRole('checkbox').first()).toBeChecked();

  await card.getByRole('button', { name: 'Add task' }).click();
  const taskModal = page.locator('.modal');
  await expect(taskModal).toBeVisible();
  await expect(taskModal.locator('#task-goal option:checked')).toHaveText(goalTitle);
  await taskModal.locator('#task-title').fill(taskTitle);
  await taskModal.getByRole('button', { name: 'Create task' }).click();

  await expect(page.getByRole('heading', { name: 'Tasks', level: 1 })).toBeVisible();
  const taskCard = page.locator('.card').filter({ hasText: taskTitle });
  await expect(taskCard).toBeVisible();
  await expect(taskCard).toContainText(goalTitle);

  const serverGoal = await waitForServerRecord(user, 'goals', (r) => r.data?.title === goalTitle && r.data?.progress === 100 && !r.deletedAt);
  const serverTask = await waitForServerRecord(user, 'tasks', (r) => r.data?.title === taskTitle && !r.deletedAt);
  expect(serverTask.data.goalId).toBe(serverGoal.id);

  const tasks = (await pullAll(user)).filter((r) => r.entity === 'tasks' && r.data?.title === taskTitle && !r.deletedAt);
  expect(tasks.length).toBe(1);
});
