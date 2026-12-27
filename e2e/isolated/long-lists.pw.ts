/** Lists longer than the dialog they stand in: the last row and the buttons stay in reach. */
import type { Locator } from '@playwright/test';
import { test, expect, signInAsAdmin } from './fixture';
import { APP } from './origins';

const template = (n: number) => ({
  id: `template-${n}`,
  name: `Example template ${n}`,
  category: 'mandate',
  signingMode: 'sequential',
  recipients: [{ name: 'Client', email: '', role: 'Client', order: 1, otpRequired: true }],
  documents: [],
  fields: [],
  version: 1,
  usageCount: 0,
  defaultExpiryDays: 30,
  createdBy: 'staff-admin',
  createdAt: '2026-12-01T08:00:00Z',
  updatedAt: '2026-12-01T08:00:00Z',
});

/** Scrolls to it the way a person would have to, and checks that the dialog still holds it. */
async function expectInReach(dialog: Locator, item: Locator) {
  await item.scrollIntoViewIfNeeded();
  await expect(item).toBeInViewport({ ratio: 1 });
  const outer = (await dialog.boundingBox())!;
  const inner = (await item.boundingBox())!;
  expect(inner.y).toBeGreaterThanOrEqual(outer.y);
  expect(inner.y + inner.height).toBeLessThanOrEqual(outer.y + outer.height);
}

test('every template can be chosen, and a batch from a CSV can be sent', async ({
  page,
  service,
}) => {
  const answers: Record<string, unknown> = {
    '/personnel/permissions/me': { data: { isSuperAdmin: true, modules: {} } },
    '/esign/envelopes': { envelopes: [] },
    '/esign/templates': { templates: Array.from({ length: 30 }, (_, n) => template(n + 1)) },
    '/communication/groups': { data: [] },
    '/communication/clients': [],
  };
  await page.context().route('**/functions/v1/make-server-91ed8379/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^.*\/make-server-91ed8379/, '');
    if (request.method() !== 'GET' || !(path in answers)) return route.fallback();
    return route.fulfill({
      json: answers[path],
      headers: { 'access-control-allow-origin': APP },
    });
  });
  await signInAsAdmin(page, service);
  await page.goto('/admin?module=esign');

  await page.getByRole('button', { name: 'New envelope' }).first().click();
  const picker = page.getByRole('dialog', { name: 'New Envelope' });
  await expect(picker.getByText('Example template 1', { exact: true })).toBeVisible();
  await expectInReach(picker, picker.getByText('Example template 30', { exact: true }));
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Bulk send from template' }).click();
  const batch = page.getByRole('dialog', { name: 'Bulk send from template' });
  await batch.getByRole('combobox').first().click();
  await page.getByRole('option', { name: /Example template 30/ }).click();
  await batch.getByRole('tab', { name: 'CSV Import' }).click();
  await batch.getByPlaceholder(/Paste CSV/).fill('email,name\nclient@example.invalid,Example');
  await expectInReach(batch, batch.getByRole('button', { name: 'Send 1 envelope' }));
});
