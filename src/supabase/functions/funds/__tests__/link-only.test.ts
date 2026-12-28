/**
 * Which fact sheets this server may read: a site's robots.txt, and sites
 * whose terms forbid copying. The download of robots.txt is injected.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../server/stderr-logger.ts', async () =>
  (await import('../../server/__tests__/helpers/contract-harness.ts')).makeLoggerMock(),
);

const { createLinkOnlyCheck, robotsAllow, robotsRules, ROBOTS_NOTE, TERMS_NOTE } =
  await import('../link-only.ts');

const SHEETS = 'https://www.allangray.co.za/globalassets/documents-repository/fund/factsheet';
/** As Allan Gray's site has it, shortened. */
const ALLAN_GRAY = [
  'User-agent: *',
  'Disallow: /globalassets/documents-repository/fund/factsheet/27four*.pdf',
  'Disallow: /globalassets/documents-repository/fund/factsheet/Coronation*.pdf ',
  'Disallow: /authors-listing$',
  'Allow:/authors-listing/*/',
  '',
  'Sitemap: https://www.allangray.co.za/sitemap.xml',
].join('\r\n');

const allows = (robots: string, url: string) => robotsAllow(robotsRules(robots), url);

describe('robots.txt', () => {
  it('leaves alone the sheets a site keeps from automated readers, and reads the others', () => {
    const coronation = `${SHEETS}/Coronation%20Global%20Emerging%20Markets%20Fund%20(USD)/Files/CUGEC%20-%202026-11.pdf`;
    expect(allows(ALLAN_GRAY, coronation)).toBe(false);
    expect(allows(ALLAN_GRAY, `${SHEETS}/27four%20Shari%27ah/Files/SBPA4.pdf`)).toBe(false);
    expect(allows(ALLAN_GRAY, `${SHEETS}/Allan%20Gray%20Balanced%20Fund/Files/AGBF.pdf`)).toBe(
      true,
    );
  });

  it('reads "$" as the end of the address, and lets the longer rule win', () => {
    expect(allows(ALLAN_GRAY, 'https://www.allangray.co.za/authors-listing')).toBe(false);
    expect(allows(ALLAN_GRAY, 'https://www.allangray.co.za/authors-listing/x/')).toBe(true);
    const robots = 'User-agent: *\nDisallow: /files/\nAllow: /files/funds/\nDisallow: /*.xls$';
    expect(allows(robots, 'https://example.com/files/a.pdf')).toBe(false);
    expect(allows(robots, 'https://example.com/files/funds/a.pdf')).toBe(true);
    expect(allows(robots, 'https://example.com/a.xls')).toBe(false);
    expect(allows(robots, 'https://example.com/a.xlsx')).toBe(true);
  });

  it('follows the rules for everyone, unless the site has some for this server', () => {
    const others = 'User-agent: BadBot\nDisallow: /\n\nUser-agent: *\nDisallow:';
    expect(allows(others, 'https://example.com/a.pdf')).toBe(true);
    const ours = 'User-agent: *\nDisallow: /\n\nUser-agent: KnowledgeIndexer\nAllow: /';
    expect(allows(ours, 'https://example.com/a.pdf')).toBe(true);
    const shared = 'User-agent: BadBot\nUser-agent: *\nDisallow: /private';
    expect(allows(shared, 'https://example.com/private/a.pdf')).toBe(false);
  });

  it('finds no rules in a web page served in place of the file', () => {
    expect(robotsRules('<!DOCTYPE html><html><body>Please wait: loading</body></html>')).toEqual(
      [],
    );
  });
});

describe('createLinkOnlyCheck', () => {
  it('says why a sheet is only linked, and asks each site once an hour', async () => {
    let now = 0;
    const robots = vi.fn(async () => ALLAN_GRAY);
    const linkOnly = createLinkOnlyCheck(robots, () => now);
    expect(await linkOnly(`${SHEETS}/27four/a.pdf`)).toBe(ROBOTS_NOTE);
    expect(await linkOnly(`${SHEETS}/Allan%20Gray/a.pdf`)).toBeNull();
    expect(robots.mock.calls).toEqual([['https://www.allangray.co.za']]);
    now = 61 * 60 * 1000;
    await linkOnly(`${SHEETS}/Allan%20Gray/a.pdf`);
    expect(robots).toHaveBeenCalledTimes(2);
  });

  it('never reads a site whose terms forbid copying, whatever its robots.txt says', async () => {
    const robots = vi.fn(async () => '');
    const linkOnly = createLinkOnlyCheck(robots);
    for (const site of [
      'www.bcis.co.za',
      'wealth.momentum.co.za',
      'www.discovery.co.za',
      'www.oldmutualinvest.com',
    ]) {
      expect(await linkOnly(`https://${site}/sheets/a.pdf`)).toBe(TERMS_NOTE);
    }
    expect(robots).not.toHaveBeenCalled();
  });

  it('takes a site whose robots.txt cannot be fetched to have none', async () => {
    const linkOnly = createLinkOnlyCheck(async () => {
      throw new Error('404');
    });
    expect(await linkOnly('https://example.com/a.pdf')).toBeNull();
    expect(await linkOnly('not an address')).toBeNull();
  });
});
