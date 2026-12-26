/** The Agent Hub's agent list and access form, with a super admin's data served locally. */
import { test, expect } from './fixture';
import { APP } from './origins';

test('what an agent can do is saved and fits on a small phone', async ({ page, service }) => {
  const agent = {
    id: 'c1',
    name: 'Example agent',
    tool: 'chatgpt',
    serviceIds: ['s1'],
    passwords: 'ask',
    writesSkills: true,
    redirectUri: '',
    status: 'active',
    createdAt: '2026-11-28T09:00:00Z',
    expiresAt: '2099-11-28T09:00:00Z',
    lastUsed: null,
  };
  const saved: unknown[] = [];
  const answers: Record<string, unknown> = {
    '/personnel/permissions/me': { data: { isSuperAdmin: true, modules: {} } },
    '/password-vault/services': { items: [{ id: 's1', name: 'Example provider', logins: 0 }] },
    '/password-vault/connections': {
      items: [agent],
      aiPaused: false,
      work: { c1: { open: 2, startedAt: null } },
    },
    '/password-vault/approvals': { items: [] },
    '/password-vault/suggestions': { items: [], more: false },
    '/password-vault/procedure-suggestions': { items: [], more: false },
  };
  await page.context().route('**/functions/v1/make-server-91ed8379/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^.*\/make-server-91ed8379/, '');
    const reply = (json: unknown) =>
      route.fulfill({ json, headers: { 'access-control-allow-origin': APP } });
    if (request.method() === 'PUT' && path === '/password-vault/connections/c1') {
      saved.push(request.postDataJSON());
      return reply(Object.assign(agent, request.postDataJSON()));
    }
    if (request.method() === 'GET' && path in answers) return reply(answers[path]);
    return route.fallback();
  });

  await page.goto('/login');
  const main = page.getByRole('main');
  await main.getByRole('textbox', { name: 'Email Address' }).fill(service.people.admin.email);
  await main.locator('input[type=password]').fill(service.auth.password);
  await main.getByRole('button', { name: 'Log In', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Two-Factor Authentication' })).toBeVisible();
  await page.locator('input[inputmode=numeric]').first().focus();
  await page.keyboard.type(service.auth.codeFor('admin'));
  await expect(page).toHaveURL(/\/admin/);

  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/admin?module=password-manager');
  const can = page.getByRole('list', { name: 'What Example agent can do' });
  await expect(can.getByRole('listitem')).toHaveText([
    'Tasks',
    'No clients',
    'Skills: read and suggest',
    'Passwords: ask me',
  ]);
  await expect(page.getByText('2 tasks open')).toBeVisible();
  await expect(page.getByRole('list', { name: 'What Vasco can do' })).toBeVisible();
  const change = (await page.getByRole('button', { name: 'Change' }).boundingBox())!;
  for (const label of await can.getByRole('listitem').all()) {
    const box = (await label.boundingBox())!;
    const apart =
      box.x + box.width <= change.x ||
      box.y + box.height <= change.y ||
      change.y + change.height <= box.y;
    expect(apart, (await label.textContent()) + ' is clear of the Change button').toBe(true);
  }

  await page.getByRole('button', { name: 'Change' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'The client on its task' }).click();
  expect(await dialog.evaluate((d) => d.scrollWidth - d.clientWidth)).toBe(0);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(can.getByRole('listitem').nth(1)).toHaveText('Client on its task');

  await page.getByRole('button', { name: 'Change' }).click();
  const choice = (row: string, name: string) =>
    dialog.getByRole('group', { name: row, exact: true }).getByRole('button', { name });
  await choice('Tasks', 'Off').click();
  await choice('Make tasks', 'On').click();
  await choice('Submissions', 'Make tasks').click();
  expect(await dialog.evaluate((d) => d.scrollWidth - d.clientWidth)).toBe(0);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(can.getByRole('listitem').first()).toHaveText('No tasks');
  await expect(can.getByRole('listitem').nth(1)).toHaveText('Makes tasks');
  await expect(can.getByText('Submissions: read and make tasks', { exact: true })).toBeVisible();

  // How it runs: the steps and the instructions to copy fit a small phone.
  await expect(page.getByText('No schedule: it works only when someone asks it to')).toBeVisible();
  await page.getByRole('button', { name: 'Set up schedule for Example agent' }).click();
  const schedule = page.getByRole('dialog', { name: 'How Example agent runs' });
  await expect(schedule.getByText('Its tasks are off.')).toBeVisible();
  await schedule.getByRole('button', { name: 'Cancel' }).click();
  Object.assign(agent, { tasks: 'work', tasksCheckedAt: '2026-12-23T08:05:00Z' });
  await page.reload();
  await expect(page.getByText(/^Checked its tasks 23 Dec/)).toBeVisible();
  await page.getByRole('button', { name: 'Set up schedule for Example agent' }).click();
  expect(await schedule.evaluate((d) => d.scrollWidth - d.clientWidth)).toBe(0);
  const runs = 'Every hour, 07:00–18:00 on weekdays';
  await schedule.getByLabel('How often it runs').fill(runs);
  await schedule.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Runs in ChatGPT: ' + runs)).toBeVisible();

  const access = {
    name: 'Example agent',
    serviceIds: ['s1'],
    passwords: 'ask',
    writesSkills: true,
  };
  expect(saved).toEqual([
    { ...access, tasks: 'work', makesTasks: false, clients: 'task', submissions: 'off' },
    { ...access, tasks: 'off', makesTasks: true, clients: 'off', submissions: 'tasks' },
    { runs },
  ]);
});
