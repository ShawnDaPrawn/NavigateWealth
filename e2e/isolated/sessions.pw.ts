import type { Page } from '@playwright/test';
import { test, expect } from './fixture';
import type { Identity } from './auth';
import { API, type LocalService } from './service';
import { APP, SDK } from './origins';
import { interceptPost } from './post';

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
 * policies, for the schemas when there are policies to read, and for the needs
 * analyses, so the local service answers all three (auth.ts).
 */
const homeLoaded = (page: Page) => page.getByRole('heading', { level: 2, name: 'Your plan' });

async function enterCode(page: Page, code: string) {
  await page.locator('input[inputmode=numeric]').first().focus();
  await page.keyboard.type(code);
}

/** Types the code with a slip in the first digit, clicks back into its box and types over it. */
async function enterCodeWithASlip(page: Page, code: string) {
  const boxes = page.getByRole('textbox', { name: /^Digit \d of 6$/ });
  await boxes.first().focus();
  await page.keyboard.type((code[0] === '0' ? '1' : '0') + code.slice(1, 5));
  await boxes.first().click();
  await page.keyboard.type(code[0]);
  await boxes.last().focus();
  await page.keyboard.type(code[5]);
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
    await enterCodeWithASlip(page, service.auth.codeFor(person));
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

test('a client can retry a rejected residence upload and save the confirmed file', async ({
  page,
  service,
}) => {
  await login(page, service, 'cedar');
  await expect(page.getByRole('heading', { name: 'Two-Factor Authentication' })).toBeVisible();
  await enterCode(page, service.auth.codeFor('cedar'));
  await expect(homeLoaded(page)).toBeVisible();
  await page.goto('/profile?tab=address');
  const id = service.people.cedar.id;
  const path = id + '/123_residence.pdf';
  const file = {
    name: 'residence.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\nsynthetic bill'),
  };
  const patches: Record<string, unknown>[] = [];
  await interceptPost(
    page,
    '/profile/personal-info',
    (body) => {
      if (body.key !== 'user_profile:' + id + ':personal_info') return { status: 403 };
      patches.push(body.data as Record<string, unknown>);
      return { status: 200, json: { success: true } };
    },
    SDK,
  );

  let attempts = 0;
  await page.route(SDK + API + '/profile/upload', async (route) => {
    const request = route.request();
    if (request.method() !== 'POST') return route.fallback();
    const headers = { 'access-control-allow-origin': APP };
    const token = request.headers().authorization?.replace(/^Bearer /, '');
    if (request.headers().origin !== APP || service.sessions.get(token) !== 'cedar')
      return route.fulfill({ status: 403, headers });
    const payload = request.postDataBuffer();
    if (!payload) throw new Error('Missing multipart upload');
    const fields = await new Response(new Uint8Array(payload), {
      headers: { 'content-type': request.headers()['content-type'] },
    }).formData();
    const document = fields.get('file');
    expect(fields.get('userId')).toBe(id);
    expect(document).toBeInstanceOf(File);
    expect((document as File).name).toBe(file.name);
    expect(Buffer.from(await (document as File).arrayBuffer())).toEqual(file.buffer);
    attempts++;
    return attempts === 1
      ? route.fulfill({ status: 503, headers, json: { error: 'Offline' } })
      : route.fulfill({ status: 200, headers, json: { success: true, path, fileName: file.name } });
  });

  const input = page.getByLabel(/Click to upload proof of residence/i);
  await input.setInputFiles(file);
  await expect(page.getByText(/Proof of residence upload failed/).first()).toBeVisible();
  await expect(page.getByText('Document uploaded successfully')).toHaveCount(0);
  expect(patches).toEqual([]);
  await input.setInputFiles(file);
  await expect(page.getByText('Document uploaded successfully')).toBeVisible();
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  expect(attempts).toBe(2);
  expect(patches).toHaveLength(1);
  expect(patches[0]).toEqual({
    proofOfResidenceUploaded: true,
    proofOfResidencePath: path,
    proofOfResidenceFileName: file.name,
  });
});
