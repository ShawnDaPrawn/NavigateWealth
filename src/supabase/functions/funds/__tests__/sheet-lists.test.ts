/**
 * Finding this month's address for a sheet on the page where its manager lists them.
 * The addresses are real ones; the page around them is not.
 *
 * Run: npx vitest run src/supabase/functions/funds
 */
import { describe, expect, it } from 'vitest';

import { listedLink, listFor, pdfLinks, sheetKey } from '../sheet-lists';

const AG = 'https://www.allangray.co.za/globalassets/documents-repository/fund/factsheet';
const PRESCIENT = 'https://www.prescient.co.za/media';

describe('sheetKey', () => {
  it.each([
    [`${AG}/Allan%20Gray%20Balanced%20Fund/Files/AGBF%20-%202026-11.pdf`, 'agbf'],
    [
      `${PRESCIENT}/fcfppzwm/prescient-defensive-fund-a1-november-2026-pabsa1.pdf`,
      'prescient defensive fund a1 pabsa1',
    ],
    [`${PRESCIENT}/ywuhdvc2/2026-10-27four-global-fund.pdf`, '27four global fund'],
    [
      `${PRESCIENT}/b3bd/long-beach-flexible-prescient-fund_30-november-2026.pdf`,
      'long beach flexible prescient fund',
    ],
    [
      `${PRESCIENT}/tdja/trg-global-flexible-prescient-ff-30092026.pdf`,
      'trg global flexible prescient ff',
    ],
    [`${PRESCIENT}/1sep/20261031-stonehage-fund-d1-mdd.pdf`, 'stonehage fund d1 mdd'],
    [
      'https://cdn.prod.website-files.com/698c/6b200c94bcbbf97d7c606032_Camissa%20Balanced%20Fund_2611.pdf',
      'camissa balanced fund',
    ],
  ])('%s', (url, key) => expect(sheetKey(url)).toBe(key));

  it('keeps the class, which tells two sheets of one fund apart', () => {
    expect(sheetKey(`${PRESCIENT}/a/x-fund-a1-nov-2026.pdf`)).not.toBe(
      sheetKey(`${PRESCIENT}/b/x-fund-a2-nov-2026.pdf`),
    );
  });
});

describe('pdfLinks', () => {
  it('reads links with spaces, brackets and escapes, relative to the page', () => {
    const html = `<a href="/files/A Fund (Class A)/AF - 2026-11.pdf" target="_blank">Nov</a>
      <a href="https://cdn.example.com/a&amp;b.pdf?v=2">x</a> {"url":"https:\\/\\/example.com\\/c.pdf"}
      <a href="/d.pdf?token=t&amp;version=2#page=1">d</a> <a href="/about">About</a>`;
    expect(pdfLinks(html, 'https://example.com/funds/')).toEqual([
      'https://example.com/files/A%20Fund%20(Class%20A)/AF%20-%202026-11.pdf',
      'https://cdn.example.com/a&b.pdf?v=2',
      'https://example.com/c.pdf',
      'https://example.com/d.pdf?token=t&version=2',
    ]);
  });
});

describe('listedLink', () => {
  const OCTOBER = `${PRESCIENT}/aaaa/x-prescient-fund-a1-october-2026.pdf`;
  const NOVEMBER = `${PRESCIENT}/bbbb/x-prescient-fund-a1-november-2026.pdf`;
  const OTHER = `${PRESCIENT}/cccc/x-prescient-fund-a2-november-2026.pdf`;

  it('finds the same sheet under its new address', () => {
    expect(listedLink(OCTOBER, [OTHER, NOVEMBER])).toBe(NOVEMBER);
  });

  it('says nothing when the sheet is not listed, or two are under its name', () => {
    expect(listedLink(OCTOBER, [OTHER])).toBeNull();
    expect(listedLink(OCTOBER, [OCTOBER, NOVEMBER])).toBeNull();
  });

  it('keeps an address that is only written differently', () => {
    const saved = `${AG}/Fund%20%5BZAR%5D/Files/CGEFP%20-%202026-11.pdf`;
    expect(listedLink(saved, [`${AG}/Fund%20[ZAR]/Files/CGEFP%20-%202026-11.pdf`])).toBe(saved);
  });
});

it('knows whose list covers an address', () => {
  expect(listFor(`${AG}/x/Files/X%20-%202026-11.pdf`)?.pages).toEqual([
    'https://www.allangray.co.za/what-we-offer/unit-trusts/',
  ]);
  expect(listFor('https://cdn.prod.website-files.com/another-site/x.pdf')).toBeUndefined();
});
