import { PDFDocument } from 'pdf-lib';
import type { Page, Route } from '@playwright/test';
import { test, expect } from './fixture';
import { APP, FUNCTIONS } from './origins';
import { API } from './service';

/*
 * Start, then "Next field", takes the signer through the required fields in
 * reading order, as DocuSign does: a free-text field opens in place with the
 * caret in it, a field with a format opens its dialog, a tick box is brought
 * into view for the signer to tap, and the signature on the second page is
 * scrolled to and opened, then the initials after it, on a fresh pad. Enter,
 * or a dialog's Confirm or Adopt, moves on by itself.
 * The signer used to be scrolled to the first empty field and left to find
 * and open everything else (owner's request, 2026-12-21).
 */

const field = (id: string, type: string, page: number, y: number, extra = {}) => ({
  id,
  type,
  page,
  x: 12,
  y,
  width: 220,
  height: 28,
  required: true,
  signer_id: 'signer-steps',
  ...extra,
});

const session = {
  envelope_id: 'envelope-steps',
  envelope_title: 'Steps check',
  envelope_status: 'sent',
  signer_id: 'signer-steps',
  signer_name: 'Step Signer',
  signer_email: 'signer@example.test',
  signer_status: 'viewed',
  otp_required: false,
  otp_verified: true,
  is_turn: true,
  missing_factors: [],
  challenge_required: false,
  document_url: APP + '/steps-form.pdf',
  page_count: 2,
  // Listed out of order: the steps follow the page, not this list.
  fields: [
    field('sig', 'signature', 2, 70, { width: 200, height: 50 }),
    field('init', 'initials', 2, 85, { width: 90, height: 40 }),
    field('agree', 'checkbox', 1, 60, { width: 16, height: 16 }),
    field('name', 'text', 1, 20, { metadata: { format: 'free_text', label: 'Full name' } }),
    field('note', 'text', 1, 30, { required: false }),
    field('email', 'text', 1, 40, { metadata: { format: 'email' } }),
  ],
};

async function formPdf() {
  const pdf = await PDFDocument.create();
  pdf.addPage([595, 842]);
  pdf.addPage([595, 842]);
  return Buffer.from(await pdf.save());
}

function cors(route: Route, json: unknown) {
  if (route.request().method() === 'POST') {
    return route.fulfill({ json, headers: { 'access-control-allow-origin': APP } });
  }
  return route.fulfill({
    status: 204,
    headers: {
      'access-control-allow-origin': APP,
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers':
        route.request().headers()['access-control-request-headers'] ?? '',
    },
  });
}

test.beforeEach(async ({ page }) => {
  const body = await formPdf();
  await page.route(APP + '/steps-form.pdf', (route) =>
    route.fulfill({ contentType: 'application/pdf', body }),
  );
  await page.route(FUNCTIONS + API + '/esign/signer/**', (route) =>
    cors(route, route.request().url().endsWith('/validate') ? session : { success: true }),
  );
});

const main = (page: Page) => page.locator('.nwes-act-main');

async function start(page: Page) {
  await page.goto('/sign?token=steps-check-token');
  await expect(main(page)).toHaveText('Start', { timeout: 30_000 });
  await expect(main(page)).toBeEnabled({ timeout: 30_000 });
  await main(page).click();
}

const DESKTOP_ONLY = 'A phone asks each field in the sheet: see the phone test below';

test('Start and each save take the signer through the required fields in order', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'mobile', DESKTOP_ONLY);
  await start(page);

  // 1. Free text, in place: the caret is in it, so a phone shows its keyboard.
  const name = page.locator('#field-name input');
  await expect(name).toBeFocused();
  await expect(name).toBeInViewport();
  await name.fill('Step Signer');
  await name.press('Enter');

  // 2. The optional note is passed over; the email's format is checked in its dialog.
  const email = page.getByRole('dialog').getByLabel('Value');
  await expect(email).toBeVisible();
  await email.fill('signer@example.test');
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();

  // 3. The tick box is brought into view and focused, not ticked for the signer.
  const agree = page.locator('#field-agree');
  await expect(agree).toBeFocused();
  await expect(agree).toBeInViewport();
  await expect(agree).toHaveAccessibleName('Checkbox field, required');
  await agree.click();
  await expect(agree).toHaveAccessibleName('Checkbox field, completed');

  // 4. Next field scrolls to the signature on page 2 and opens it.
  await expect(main(page)).toHaveText('Next field');
  await main(page).click();
  const adopt = page.getByRole('dialog').getByRole('button', { name: /^adopt signature$/i });
  await expect(adopt).toBeVisible();
  await expect(page.locator('#field-sig')).toBeInViewport();
  const typeTab = page.getByRole('dialog').getByRole('tab', { name: /type/i });
  await typeTab.click();
  await expect(page.getByRole('dialog').getByRole('textbox')).toHaveValue('Step Signer');
  await adopt.click();

  // 5. Adopting it opens the initials, seeded with the initials, not the name.
  const adoptInitials = page.getByRole('dialog').getByRole('button', { name: /^adopt initials$/i });
  await expect(adoptInitials).toBeVisible();
  await typeTab.click();
  await expect(page.getByRole('dialog').getByRole('textbox')).toHaveValue('SS');
  await adoptInitials.click();

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(main(page)).toHaveText('Finish');
  await expect(page.getByRole('status').filter({ hasText: 'required' })).toHaveText(
    '5 of 5 required',
  );
  await expect(page.locator('#field-note')).toHaveAccessibleName('Text field');
});

test('a field left empty is passed over and comes round again', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', DESKTOP_ONLY);
  await start(page);
  await expect(page.locator('#field-name input')).toBeFocused();

  // Next without typing: on to the email's dialog; closing it leaves it empty.
  await main(page).click();
  await expect(page.getByRole('dialog').getByLabel('Value')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await main(page).click();
  await expect(page.locator('#field-agree')).toBeFocused();
  await main(page).click();
  await expect(
    page.getByRole('dialog').getByRole('button', { name: /^adopt signature$/i }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await main(page).click();
  await expect(
    page.getByRole('dialog').getByRole('button', { name: /^adopt initials$/i }),
  ).toBeVisible();
  await page.keyboard.press('Escape');

  // Round again to the first field, still empty, back in view.
  await main(page).click();
  await expect(page.locator('#field-name input')).toBeFocused();
  await expect(page.locator('#field-name input')).toBeInViewport();
});

test('on a phone each field is asked in the sheet, with Back and Next', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'The field sheet is the phone layout');
  await start(page);
  const sheet = page.getByRole('dialog');
  const input = sheet.locator('#nwes-ask-input');
  const next = (name: string | RegExp) => sheet.getByRole('button', { name }).click();

  // 1. The first field is asked in the sheet under its own label, not typed
  //    into its box on the page; the box sits in view above the sheet.
  await expect(sheet.getByText('Full name', { exact: true })).toBeVisible();
  await expect(sheet.getByText('Required', { exact: true })).toBeVisible();
  await expect(input).toBeFocused();
  await expect(input).toHaveCSS('font-size', '16px');
  await expect(page.locator('#field-name input')).toHaveCount(0);
  const box = await page.locator('#field-name').boundingBox();
  const sheetBox = await sheet.boundingBox();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(sheetBox!.y);
  await expect(sheet.getByRole('button', { name: 'Previous field' })).toBeDisabled();

  // 2. Skip leaves it empty and asks the email, with the email keyboard.
  await next(/^skip for now/i);
  await expect(sheet.getByText('Enter your email address')).toBeVisible();
  await expect(input).toHaveAttribute('type', 'email');
  await expect(input).toHaveAttribute('autocomplete', 'email');
  await expect(input).toHaveAttribute('enterkeyhint', 'next');
  await input.fill('not an email');
  await next(/^next/i);
  await expect(sheet.getByRole('alert')).toHaveText('Please enter a valid email address.');
  await input.fill('signer@example.test');

  // 3. Back keeps the email and returns to the name, still empty.
  await next('Previous field');
  await expect(sheet.getByText('Full name', { exact: true })).toBeVisible();
  await expect(input).toHaveValue('');
  await input.fill('Step Signer');
  await input.press('Enter');

  // 4. The email is already in, so Next goes on to the tick box. It has no
  //    question to ask: the sheet closes and the box is brought into view.
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('#field-agree')).toBeFocused();
  await expect(page.locator('#field-agree')).toBeInViewport();
  await expect(page.locator('#field-name')).toHaveAccessibleName(
    'Full name field, completed: Step Signer',
  );
  await expect(page.locator('#field-email')).toHaveAccessibleName(
    /^Text field, completed: \S+@\S+$/,
  );
  await page.locator('#field-agree').click();

  // 5. The signature and initials open in their own sheets, as on a desktop.
  await main(page).click();
  const dialog = page.getByRole('dialog');
  const typeTab = dialog.getByRole('tab', { name: /type/i });
  await typeTab.click();
  await expect(dialog.getByRole('textbox')).toHaveValue('Step Signer');
  await dialog.getByRole('button', { name: /^adopt signature$/i }).click();
  await expect(dialog.getByRole('button', { name: /^adopt initials$/i })).toBeVisible();
  await typeTab.click();
  await expect(dialog.getByRole('textbox')).toHaveValue('SS');
  await dialog.getByRole('button', { name: /^adopt initials$/i }).click();

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(main(page)).toHaveText('Finish');
  await expect(page.getByRole('status').filter({ hasText: 'required' })).toHaveText(
    '5 of 5 required',
  );
});
