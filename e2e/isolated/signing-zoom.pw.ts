import { PDFDocument, rgb } from 'pdf-lib';
import type { Page } from '@playwright/test';
import { test, expect } from './fixture';
import { APP, FUNCTIONS } from './origins';
import { API } from './service';

/*
 * The signing page keeps each field on its line at every zoom.
 *
 * The page box used to be held to the screen's width while the PDF drawing
 * inside it kept its zoomed pixel size, so on a phone the drawing was cropped
 * and the fields (placed as percentages of the box) slid towards its top-left
 * as the signer zoomed in. Here the PDF has a coloured block under each field;
 * at each zoom the test reads the drawing's own pixel under the middle of each
 * field, as the screen shows it, and checks that the drawing fills its page.
 */

const SIZES = [
  { width: 612, height: 792 }, // US Letter: wider than the A4 a phone was fitted to
  { width: 595, height: 842 }, // A4
];
// x and y are percentages of the page; width and height are PDF points.
const FIELDS = [
  { id: 'first', page: 1, x: 20, y: 30, width: 180, height: 24, color: [255, 0, 0] },
  { id: 'corner', page: 1, x: 60, y: 85, width: 150, height: 30, color: [0, 160, 0] },
  { id: 'second', page: 2, x: 10, y: 10, width: 200, height: 40, color: [0, 0, 255] },
];

async function formPdf() {
  const pdf = await PDFDocument.create();
  const pages = SIZES.map((size) => pdf.addPage([size.width, size.height]));
  for (const f of FIELDS) {
    const { width, height } = SIZES[f.page - 1];
    const [r, g, b] = f.color.map((c) => c / 255);
    pages[f.page - 1].drawRectangle({
      x: (f.x / 100) * width,
      y: height - (f.y / 100) * height - f.height,
      width: f.width,
      height: f.height,
      color: rgb(r, g, b),
    });
  }
  return Buffer.from(await pdf.save());
}

const session = {
  envelope_id: 'envelope-zoom',
  envelope_title: 'Zoom check',
  envelope_status: 'sent',
  signer_id: 'signer-zoom',
  signer_name: 'Zoom Signer',
  signer_email: 'signer@example.test',
  signer_status: 'viewed',
  otp_required: false,
  otp_verified: true,
  is_turn: true,
  missing_factors: [],
  challenge_required: false,
  document_url: APP + '/zoom-form.pdf',
  page_count: SIZES.length,
  fields: FIELDS.map(({ id, page, x, y, width, height }) => ({
    id,
    type: 'text',
    page,
    x,
    y,
    width,
    height,
    required: true,
    signer_id: 'signer-zoom',
  })),
};

test.beforeEach(async ({ page }) => {
  const body = await formPdf();
  await page.route(APP + '/zoom-form.pdf', (route) =>
    route.fulfill({ contentType: 'application/pdf', body }),
  );
  await page.route(FUNCTIONS + API + '/esign/signer/validate', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          json: session,
          headers: { 'access-control-allow-origin': APP },
        })
      : route.fulfill({
          status: 204,
          headers: {
            'access-control-allow-origin': APP,
            'access-control-allow-methods': 'POST, OPTIONS',
            'access-control-allow-headers':
              route.request().headers()['access-control-request-headers'] ?? '',
          },
        }),
  );
});

const zoomValue = (page: Page) => page.locator('.nwes-zoom-value');

async function zoomTo(page: Page, goal: number) {
  for (let i = 0; i < 30; i++) {
    const current = Number.parseInt(await zoomValue(page).innerText(), 10);
    if (Math.abs(current - goal) < 10) return current;
    await page.getByRole('button', { name: current < goal ? 'Zoom in' : 'Zoom out' }).click();
  }
  throw new Error('Cannot reach ' + goal + '% zoom');
}

/** What the screen shows under the middle of each field, and how each page's drawing sits. */
async function underFields(page: Page) {
  return page.evaluate((fields) => {
    return fields.map((f) => {
      const sheet = document.querySelector<HTMLElement>(
        `article[aria-label="Page ${f.page} of 2"]`,
      )!;
      const canvas = sheet.querySelector('canvas')!;
      const field = document.getElementById('field-' + f.id)!;
      const s = sheet.getBoundingClientRect();
      const c = canvas.getBoundingClientRect();
      const r = field.getBoundingClientRect();
      // The drawing's pixel under the middle of the field, as displayed.
      const px = ((r.left + r.width / 2 - c.left) / c.width) * canvas.width;
      const py = ((r.top + r.height / 2 - c.top) / c.height) * canvas.height;
      const ink =
        canvas.width && canvas.height
          ? Array.from(canvas.getContext('2d')!.getImageData(px, py, 1, 1).data)
          : [];
      return {
        id: f.id,
        ink,
        drawingFillsPage:
          Math.abs(c.left - s.left) < 1 &&
          Math.abs(c.top - s.top) < 1 &&
          Math.abs(c.width - s.width) < 1 &&
          Math.abs(c.height - s.height) < 1,
        // Where the field sits on its page, as shares of the page.
        at: [(r.left - s.left) / s.width, (r.top - s.top) / s.height],
      };
    });
  }, FIELDS);
}

async function expectLocked(page: Page) {
  for (const f of FIELDS) {
    // Bring each page into view so it is drawn at this zoom.
    await page.locator('#field-' + f.id).scrollIntoViewIfNeeded();
  }
  await expect
    .poll(async () => {
      const seen = await underFields(page);
      return seen.map(({ id, ink, drawingFillsPage, at }) => ({
        id,
        ink: ink.slice(0, 3),
        drawingFillsPage,
        at: at.map((v) => Math.round(v * 100)),
      }));
    })
    .toEqual(
      FIELDS.map((f) => ({ id: f.id, ink: f.color, drawingFillsPage: true, at: [f.x, f.y] })),
    );
}

/**
 * The page and the spot on it (as shares of the page) under a point of the
 * screen: by default the middle of the document area in view, where the page
 * takes the spot to keep from.
 */
async function spotAt(page: Page, point?: { x: number; y: number }) {
  return page.evaluate((point) => {
    const main = document.querySelector('main[aria-label="Document"]')!;
    const box = main.getBoundingClientRect();
    const x = point?.x ?? (Math.max(box.left, 0) + Math.min(box.right, innerWidth)) / 2;
    const y = point?.y ?? (Math.max(box.top, 0) + Math.min(box.bottom, innerHeight)) / 2;
    for (const sheet of document.querySelectorAll('article')) {
      const r = sheet.getBoundingClientRect();
      if (y >= r.top && y <= r.bottom) {
        return {
          page: sheet.getAttribute('aria-label'),
          fx: (x - r.left) / r.width,
          fy: (y - r.top) / r.height,
          x,
          y,
        };
      }
    }
    return null;
  }, point);
}

async function open(page: Page) {
  await page.goto('/sign?token=zoom-check-token');
  await expect(page.locator('#field-first')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('article').first().locator('.nwes-page-skel')).toHaveCount(0, {
    timeout: 30_000,
  });
}

test('each field stays on its line at every zoom, and a wide page scrolls sideways', async ({
  page,
}, info) => {
  await open(page);
  const phone = info.project.name === 'mobile';

  // A phone opens with the page fitted to the screen's width (from the PDF's
  // own width, not an A4 guess): nothing hangs off the side.
  const fitted = await page.locator('main[aria-label="Document"]').evaluate((main) => ({
    scroll: main.scrollWidth - main.clientWidth,
  }));
  expect(fitted.scroll).toBeLessThanOrEqual(1);
  await expectLocked(page);

  const steps = phone ? [100, 150, 200, 60] : [150, 200, 50, 100];
  for (const goal of steps) {
    await zoomTo(page, goal);
    await expectLocked(page);
    if (goal >= 150) {
      // Wider than the screen: the page scrolls sideways and its far edge is reachable.
      const edge = await page.locator('main[aria-label="Document"]').evaluate((main) => {
        main.scrollLeft = main.scrollWidth;
        const sheet = main.querySelector('article')!.getBoundingClientRect();
        const area = main.getBoundingClientRect();
        return { overflow: main.scrollWidth > main.clientWidth, right: sheet.right - area.right };
      });
      if (phone) expect(edge.overflow).toBe(true);
      expect(edge.right).toBeLessThanOrEqual(1);
    }
  }
});

test('zooming keeps the spot in the middle of the view where it was', async ({ page }) => {
  await open(page);
  // Put a spot low on the first page in the middle of the view.
  await page.evaluate(() => {
    const sheet = document.querySelector('article')!.getBoundingClientRect();
    window.scrollBy(0, sheet.top + sheet.height * 0.7 - innerHeight / 2);
  });
  for (const button of ['Zoom in', 'Zoom in', 'Zoom out']) {
    const before = await spotAt(page);
    expect(before).not.toBeNull();
    await page.getByRole('button', { name: button }).click();
    const after = await spotAt(page, before!);
    expect(after?.page).toBe(before!.page);
    expect(Math.abs(after!.fy - before!.fy)).toBeLessThan(0.01);
    expect(Math.abs(after!.fx - before!.fx)).toBeLessThan(0.01);
  }
});
