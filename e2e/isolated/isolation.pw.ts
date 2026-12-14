import { test, expect, isolate } from './fixture';
import { APP, assertLocal, FUNCTIONS } from './origins';
import { API, LocalService } from './service';

test('the real reset form records exactly one local email', async ({ page, service }) => {
  await page.goto('/forgot-password');
  await page
    .getByRole('main')
    .getByRole('textbox', { name: 'Email Address' })
    .fill(service.people.cedar.email);
  await page.getByRole('button', { name: 'Send Reset Link' }).click();
  await expect(page.getByRole('heading', { name: 'Check Your Email' })).toBeVisible();
  expect(service.deliveries).toEqual(['mail']);
});

test('two browsers have independent users, sessions and storage', async ({
  browser,
  page,
  service,
}) => {
  await page.goto('/login');
  await expect(
    page.getByRole('main').getByRole('textbox', { name: 'Email Address' }),
  ).toBeVisible();
  expect(Object.values(service.people).map((p) => p.role)).toEqual([
    'client',
    'client',
    'adviser',
    'admin',
  ]);
  expect(service.people.cedar.id).not.toBe(service.people.maple.id);
  expect(service.deliveries).toEqual([]);
  expect(service.sessions.size).toBe(0);
  expect(await page.evaluate(() => localStorage.getItem('isolation-marker'))).toBeNull();
  await page.evaluate(() => localStorage.setItem('isolation-marker', 'one'));
  service.sessions.set('local-session', 'maple');
  const other = await browser.newContext({ baseURL: APP, serviceWorkers: 'block' });
  try {
    const second = await isolate(other);
    const tab = await other.newPage();
    await tab.goto('/login');
    expect(await tab.evaluate(() => localStorage.getItem('isolation-marker'))).toBeNull();
    expect(second.sessions.size).toBe(0);
    expect(second.people.cedar).not.toBe(service.people.cedar);
    expect(second.blockedWrites).toEqual([]);
  } finally {
    await other.close();
  }
});

test('outgoing requests and unexpected origins cannot reach a delivery', async ({
  page,
  service,
}) => {
  const external = 'https://outside.example.invalid';
  expect(() => assertLocal(external)).toThrow(/loopback/);
  await page.goto('/login');
  const path = API + '/auth/password-reset';
  const body = { email: service.people.maple.email };
  const blocked = await page.evaluate(
    async ({ url, body }) => {
      try {
        await fetch(url, { method: 'POST', body: JSON.stringify(body) });
        return false;
      } catch {
        return true;
      }
    },
    { url: external + path, body },
  );
  expect(blocked).toBe(true);
  expect(service.blockedWrites.splice(0)).toEqual(['POST']);
  for (const [source, target] of [
    [external, FUNCTIONS],
    [APP, external],
    [APP + '.invalid', FUNCTIONS],
  ]) {
    expect(
      service.handle({ url: new URL(path, target), origin: source, method: 'POST', body }).status,
    ).toBe(403);
  }
  expect(service.deliveries).toEqual([]);
});

test('delivery adapters are local and state is disposable', async ({ service }) => {
  for (const path of [
    '/esign/envelopes/fixture/invites',
    '/integrations/portal-jobs',
    '/ai-intelligence/chat',
  ]) {
    expect(
      service.handle({ url: new URL(API + path, FUNCTIONS), origin: APP, method: 'POST' }).status,
    ).toBe(200);
  }
  expect(service.deliveries).toEqual(['document', 'provider', 'ai']);
  const next = new LocalService();
  expect(next.deliveries).toEqual([]);
});
