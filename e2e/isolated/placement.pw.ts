import { PDFDocument, degrees, rgb } from 'pdf-lib';
import {
  fieldRectInDisplay,
  pageFrame,
} from '../../src/supabase/functions/server/esign-page-frame';
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixture';
import { APP } from './origins';

const studio = '/e2e/isolated/studio.html';

async function samplePdf(replacement = false) {
  const pdf = await PDFDocument.create();
  const first = pdf.addPage([600, 800]);
  first.drawRectangle({ x: 280, y: 380, width: 40, height: 40, color: rgb(1, 0, 0) });
  if (!replacement) {
    const second = pdf.addPage([480, 640]);
    second.setRotation(degrees(90));
    // After rotation, the target centre is 320pt from the left and 120pt
    // from the top. The viewer must show the actual bitmap at that point.
    second.drawRectangle({ x: 100, y: 300, width: 40, height: 40, color: rgb(0, 0, 1) });
  }
  return Buffer.from(await pdf.save());
}

test.beforeEach(async ({ page }) => {
  const body = await samplePdf();
  await page.route(APP + '/pages.pdf', (route) =>
    route.fulfill({ contentType: 'application/pdf', body }),
  );
});

test('replacing a document clears stale pages and retry fetches the new file', async ({ page }) => {
  let attempts = 0;
  const body = await samplePdf(true);
  await page.route(APP + '/replacement.pdf', (route) =>
    ++attempts === 1
      ? route.fulfill({ status: 503, body: 'unavailable' })
      : route.fulfill({ contentType: 'application/pdf', body }),
  );
  await page.goto(studio + '?reader');
  const pages = page.locator('.page-container canvas');
  await expect(pages).toHaveCount(2);
  await checkInk(pages.last(), 0.25, [0, 0, 255]);
  await page.getByRole('button', { name: 'Open replacement' }).click();
  await expect(page.getByText('Failed to load document')).toBeVisible();
  await expect(pages).toHaveCount(0);
  expect(attempts).toBe(1);
  await page.getByRole('button', { name: 'Try Again' }).click();
  await expect(pages).toHaveCount(1);
  await checkInk(pages.first(), 0.5, [255, 0, 0]);
  expect(attempts).toBe(2);
});

test('a toolbar that needs a second line leaves the signers below it free', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.goto(studio);
  const send = (await page.getByRole('button', { name: 'Send' }).boundingBox())!;
  const back = (await page.getByRole('button', { name: 'Back' }).boundingBox())!;
  expect(send.y).toBeGreaterThan(back.y + back.height);
  const signers = (await page.getByText('Signers', { exact: true }).boundingBox())!;
  expect(signers.y).toBeGreaterThan(send.y + send.height);
});

async function zoomTo(page: Page, goal: number) {
  const percent = page.getByText(/^\d+%$/).first();
  for (let i = 0; i < 14; i++) {
    const current = Number.parseInt(await percent.innerText(), 10);
    if (current === goal) return;
    await page.getByRole('button', { name: current < goal ? 'Zoom in' : 'Zoom out' }).click();
  }
  throw new Error('Cannot reach ' + goal + '% zoom');
}

// Check the actual bitmap. An overlay can be in the right place even when the
// PDF beneath it was rendered at the wrong resolution or rotated incorrectly.
async function checkInk(canvas: Locator, fractionY: number, color: number[], scale?: number) {
  await expect
    .poll(() =>
      canvas.evaluate(
        (el: HTMLCanvasElement, { y, scale }) => {
          const { width, height } = el;
          const box = el.getBoundingClientRect();
          if (scale && Math.abs(width - 640 * scale * devicePixelRatio) > 1) return null;
          if (
            Math.abs(box.width * devicePixelRatio - width) > 1 ||
            Math.abs(box.height * devicePixelRatio - height) > 1
          )
            return null;
          return Array.from(el.getContext('2d')!.getImageData(width / 2, height * y, 1, 1).data);
        },
        { y: fractionY, scale },
      ),
    )
    .toEqual([...color, 255]);
}

async function checkBox(page: Page, scale: number, expected: number[]) {
  const sheet = page.locator('.page-container').nth(1);
  const overlay = sheet.locator('[data-field-overlay]');
  await expect(overlay).toHaveCount(1);
  await expect(overlay).toContainText('Maple');
  await expect(page.locator('.page-container').first().locator('[data-field-overlay]')).toHaveCount(
    0,
  );
  await checkInk(sheet.locator('canvas'), 0.25, [0, 0, 255], scale);
  const paper = (await sheet.boundingBox())!;
  const box = (await overlay.boundingBox())!;
  expect(paper.width).toBeCloseTo(640 * scale, 0);
  expect(paper.height).toBeCloseTo(480 * scale, 0);
  const actual = [box.x - paper.x, box.y - paper.y, box.width, box.height];
  for (const [i, value] of actual.entries()) {
    expect(Math.abs(value / scale - expected[i])).toBeLessThanOrEqual(1);
  }
}

test.describe('field preparation with a full-width workspace', () => {
  test.use({ viewport: { width: 1504, height: 940 } });
  test('a rotated page keeps its signature and signer through editing and reopen', async ({
    page,
  }) => {
    await page.goto(studio);
    await page.evaluate(() => sessionStorage.setItem('refuse-save', 'true'));
    const pages = page.locator('.page-container');
    await expect(pages).toHaveCount(2);
    const second = pages.nth(1);
    await zoomTo(page, 100);
    await page.getByTitle(/Maple has no fields/).click();
    await second.scrollIntoViewIfNeeded();
    await page
      .locator('[draggable=true]')
      .filter({ hasText: 'Full legal signature' })
      .dragTo(second, {
        targetPosition: { x: 320, y: 120 },
      });
    await checkBox(page, 1, [220, 90, 200, 60]);

    const handle = second.locator('[data-resize-handle="se"]');
    await handle.hover();
    const corner = (await handle.boundingBox())!;
    await page.mouse.down();
    await page.mouse.move(corner.x + corner.width / 2 + 20, corner.y + corner.height / 2 + 10, {
      steps: 4,
    });
    await page.mouse.up();
    await checkBox(page, 1, [220, 90, 220, 70]);
    const viewer = page.locator('[tabindex="0"]:has(.page-container)').last();
    await viewer.focus();
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Alt+ArrowDown');
    const edited = [230, 91, 220, 71];
    await checkBox(page, 1, edited);
    const save = page.getByRole('button', { name: 'Save', exact: true });
    await save.click();
    await expect
      .poll(() => page.evaluate(() => sessionStorage.getItem('save-refused')))
      .toBe('yes');
    await expect(page.getByText('Unsaved changes')).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem('saved-fields'))).toBeNull();
    await checkBox(page, 1, edited);
    await page.evaluate(() => sessionStorage.removeItem('refuse-save'));
    await save.click();
    await expect(save).toBeDisabled();
    const saved = await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem('saved-fields') ?? '[]'),
    );
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      type: 'signature',
      page: 2,
      signer_id: 'recipient-Maple',
      document_id: 'pages',
      width: 220,
      height: 71,
    });
    expect(Math.abs(saved[0].x * 6.4 - 230)).toBeLessThanOrEqual(1);
    expect(Math.abs(saved[0].y * 4.8 - 91)).toBeLessThanOrEqual(1);
    // Feed the real studio payload to the server's placement conversion.
    // The server uses the lower-left corner. Top=91, height=71 on a 480pt page.
    const frame = pageFrame({ x: 0, y: 0, width: 480, height: 640 }, 90);
    const box = fieldRectInDisplay(frame, saved[0]);
    expect(Math.abs(box.x - 230)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.y - 318)).toBeLessThanOrEqual(1);
    expect([box.w, box.h]).toEqual([220, 71]);
    await page.reload();
    await expect(pages).toHaveCount(2);
    for (const zoom of [75, 100, 150]) {
      await zoomTo(page, zoom);
      await pages.first().scrollIntoViewIfNeeded();
      await second.locator('[data-field-overlay]').scrollIntoViewIfNeeded();
      await checkBox(page, zoom / 100, edited);
    }
  });
});
