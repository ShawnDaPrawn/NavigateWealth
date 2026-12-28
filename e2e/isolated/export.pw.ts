/** "Export PDF" prints a document of the app: all of it, and nothing of the screen below. */
import { PDFDocument } from 'pdf-lib';
import { test, expect } from './fixture';

test('an exported document keeps every page', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => {
    window.print = () => document.body.setAttribute('data-printed', 'yes');
  });
  await page.goto('/e2e/isolated/studio.html?export');
  await page.getByRole('button', { name: 'Export' }).click();
  // The document is taken off the screen half a second after it is printed: stop before that.
  await page.clock.runFor(1600);
  await expect(page.locator('body')).toHaveAttribute('data-printed', 'yes');

  // 40 sections of about 72 pixels need three sheets of A4. Printed as a layer
  // fixed to the window they gave one, and the rest was gone.
  const printed = await PDFDocument.load(await page.pdf({ format: 'A4' }));
  expect(printed.getPageCount()).toBe(3);
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByText('Section 40 of the document')).toBeVisible();
  await expect(page.getByText('Only on the screen')).toBeHidden();

  await page.emulateMedia({ media: 'screen' });
  await page.clock.runFor(600);
  await expect(page.getByText('Section 40 of the document')).toHaveCount(0);
  await expect(page.getByText('Only on the screen')).toBeVisible();
});
