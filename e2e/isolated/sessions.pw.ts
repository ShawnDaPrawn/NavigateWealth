import type { Page } from '@playwright/test';
import { test, expect } from './fixture';
import type { Identity } from './auth';
import type { LocalService } from './service';

// Record the event sequence, never identifiers, destinations, payloads or storage.
test.afterEach(async ({ service }) => {
  process.stdout.write('[session] ' + JSON.stringify(service.auth.events) + '\n');
});

async function login(page: Page, service: LocalService, person: Identity) {
  await page.goto('/login');
  const main = page.getByRole('main');
  await main.getByRole('textbox', { name: 'Email Address' }).fill(service.people[person].email);
  await main.locator('input[type=password]').fill(service.auth.password);
  await main.getByRole('button', { name: 'Log In', exact: true }).click();
}

/**
 * The client's Home has loaded: its "Your plan" table, which every client sees
 * (PlanTable, with or without a published needs analysis). The Home waits for
 * policies and schemas, so the local service answers both (auth.ts).
 */
const homeLoaded = (page: Page) => page.getByRole('heading', { level: 2, name: 'Your plan' });

async function enterCode(page: Page, code: string) {
  await page.locator('input[inputmode=numeric]').first().focus();
  await page.keyboard.type(code);
}

for (const person of ['cedar', 'admin'] as const) {
  test(person + ' verifies before the session is installed', async ({ page, service }) => {
    await login(page, service, person);
    await expect(page.getByRole('heading', { name: 'Two-Factor Authentication' })).toBeVisible();
    expect(service.auth.events).toEqual(['password accepted', 'challenge issued']);
    await enterCode(page, '000000');
    await expect(page.getByText('Incorrect verification code')).toBeVisible();
    expect(service.auth.events).toEqual([
      'password accepted',
      'challenge issued',
      'challenge refused',
    ]);
    await enterCode(page, service.auth.codeFor(person));
    await expect(page).toHaveURL(person === 'admin' ? /\/admin/ : /\/dashboard/);
    await expect(
      person === 'cedar'
        ? homeLoaded(page)
        : page.getByText('Audit trail', { exact: true }).first(),
    ).toBeVisible();
    expect(service.auth.events.slice(0, 6)).toEqual([
      'password accepted',
      'challenge issued',
      'challenge refused',
      'challenge verified',
      'identity loaded',
      'profile loaded',
    ]);
    expect(service.auth.events).not.toContain('premature session use');
    if (person === 'cedar') {
      await page.goto('/admin');
      await expect(page).toHaveURL(/\/dashboard$/);
      await expect(homeLoaded(page)).toBeVisible();
      // Phone and desktop share the account menu; only one of its two
      // triggers (top bar per width) is on screen.
      await page
        .getByRole('button', { name: /cedar Example, profile and sign out/i })
        .filter({ visible: true })
        .click();
      await page.getByRole('menuitem', { name: 'Sign out' }).click();
      await expect.poll(() => service.sessions.size).toBe(0);
      // The menu returns home, while the signed-out route guard can send the
      // browser straight to login. Neither path may restore a protected page.
      await expect(page).toHaveURL((url) => ['/', '/login'].includes(url.pathname));
      expect(service.auth.events).toContain('session ended');
      await page.goto('/dashboard');
      await expect(page).toHaveURL(/\/login/);
      await expect(page.getByRole('main').locator('input[type=password]')).toBeVisible();
    }
  });
}

test('a suspended client stays signed out', async ({ page, service }) => {
  service.auth.suspended.add('maple');
  await login(page, service, 'maple');
  await expect(page.getByText('Your account has been suspended.', { exact: false })).toBeVisible();
  await expect.poll(() => service.sessions.size).toBe(0);
  expect(service.auth.events).toEqual(['password accepted', 'session ended']);
  await expect(page).toHaveURL(/\/login/);
});

test('a refused refresh returns staff to login', async ({ page, service }) => {
  service.auth.expireOnDashboard = true;
  await login(page, service, 'admin');
  await expect(page.getByRole('heading', { name: 'Two-Factor Authentication' })).toBeVisible();
  await enterCode(page, service.auth.codeFor('admin'));
  await expect.poll(() => service.auth.events).toContain('refresh refused');
  await expect(page).toHaveURL(/\/login(\?|$)/);
  await expect(page.getByRole('main').locator('input[type=password]')).toBeVisible();
  expect(service.auth.events).toContain('session expired');
  expect(service.sessions.size).toBe(0);
});
