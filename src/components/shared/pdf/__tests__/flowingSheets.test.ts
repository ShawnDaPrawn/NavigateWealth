// @vitest-environment node
import { expect, it } from 'vitest';
import { onPaper } from '@/test/print-css';
import { BASE_PDF_CSS } from '../BasePdfLayout';
import { FLOWING_SHEETS_CSS } from '../flowingSheets';

it('lets one page run on over as many sheets as it needs, away from the edge of the paper', () => {
  // A form's page is one sheet, and the rest of it would be cut off.
  expect(onPaper(BASE_PDF_CSS, '.pdf-page').height).toBe('var(--a4-h)');
  expect(onPaper(BASE_PDF_CSS, '@page').margin).toBe('0');

  const css = BASE_PDF_CSS + FLOWING_SHEETS_CSS;
  expect(onPaper(css, '.pdf-page')).toMatchObject({ height: 'auto', overflow: 'visible' });
  expect(onPaper(css, '.pdf-content').height).toBe('auto');
  expect(onPaper(css, 'html').height).toBe('auto');
  expect(onPaper(css, '@page').margin).toBe('10mm 0 14mm');
  // The footer closes the document, and the number on each sheet is the sheet's own.
  expect(onPaper(css, '.pdf-footer').position).toBe('static');
  // It never stands on a sheet of its own. (Chrome keeps only neighbours together.)
  expect(onPaper(css, '.pdf-footer')['break-before']).toBe('avoid');
  expect(onPaper(css, '.pdf-content > main').display).toBe('contents');
  expect(onPaper(css, '.footer-page').display).toBe('none');
  expect(FLOWING_SHEETS_CSS).toContain('content: "Page " counter(page) " of " counter(pages)');
});
