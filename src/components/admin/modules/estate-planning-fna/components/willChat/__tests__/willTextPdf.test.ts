// @vitest-environment node
/** The PDF of a will the AI wrote, read back from the finished file. */
import JsPdf from 'jspdf';
import { expect, it } from 'vitest';
import { readPdfPages, readPdfTexts } from '@/test/pdfText';
import { buildWillTextPdf } from '../willTextPdf';

const pagesOf = (will: string, name = 'Ali Example') =>
  readPdfPages(buildWillTextPdf(JsPdf, will, name, null).output('arraybuffer'));

it('leaves the lines to sign on, and prints no sign of the markup', async () => {
  const [page] = await pagesOf(
    [
      '# LAST WILL AND TESTAMENT',
      '',
      '## 1. **Revocation**',
      'I revoke all *previous* wills. See [the Act](https://example.test/act).',
      '',
      'SIGNED at __________ on this ____ day of __________ 2026.',
      '',
      '______________________________',
      '**Testator**',
      '',
      '| Witness | Signature |',
      '| --- | --- |',
      '| 1. | ____________ |',
    ].join('\n'),
  );
  expect(page).toContain('LAST WILL AND TESTAMENT 1. Revocation I revoke all previous wills.');
  expect(page).toContain('See the Act (https://example.test/act).');
  expect(page).toContain('SIGNED at __________ on this ____ day of __________ 2026.');
  expect(page).toContain(
    '______________________________ Testator Witness Signature 1. ____________',
  );
  expect(page).not.toMatch(/[*#|]|---/);
});

it('goes on over as many pages as the will needs, each with its number', async () => {
  const clauses = Array.from({ length: 90 }, (_, i) => `${i + 1}. Clause ${i + 1} of the will.`);
  const pages = await pagesOf(clauses.join('\n'));
  expect(pages.length).toBeGreaterThan(1);
  pages.forEach((page, i) => expect(page).toContain(`Page ${i + 1}`));
  expect(pages.join(' ')).toMatch(/Clause 1 of the will\..*Clause 90 of the will\./);
});

it('keeps a long name on the page', async () => {
  const name = 'Nomfundo Thandiwe Elizabeth Mokoena-Van der Westhuizen Netshiavha';
  const doc = buildWillTextPdf(JsPdf, 'I revoke all previous wills.', name, null);
  const [texts] = await readPdfTexts(doc.output('arraybuffer'));
  expect(texts.map(({ text }) => text).join(' ')).toContain(name.toUpperCase());
  // On one line it ran over both edges of the paper.
  expect(Math.min(...texts.map(({ from }) => from))).toBeGreaterThan(50);
  expect(Math.max(...texts.map(({ to }) => to))).toBeLessThan(595 - 50);
});
