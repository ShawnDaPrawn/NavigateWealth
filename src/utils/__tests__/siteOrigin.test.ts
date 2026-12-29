import { describe, expect, it } from 'vitest';

import { normalizeNavigateWealthUrl, onWww, SITE_ORIGIN, siteAbsoluteUrl } from '../siteOrigin';

describe('siteOrigin helpers', () => {
  it('builds canonical site URLs', () => {
    expect(siteAbsoluteUrl('/links')).toBe(`${SITE_ORIGIN}/links`);
    expect(siteAbsoluteUrl('contact')).toBe(`${SITE_ORIGIN}/contact`);
  });

  it('normalizes Navigate Wealth web hosts to the canonical www domain', () => {
    expect(normalizeNavigateWealthUrl('https://navigatewealth.co.za')).toBe(SITE_ORIGIN);
    expect(normalizeNavigateWealthUrl('https://navigatewealth.co.za/contact')).toBe(
      `${SITE_ORIGIN}/contact`,
    );
    expect(normalizeNavigateWealthUrl('http://www.navigatewealth.co.za/services?x=1#quote')).toBe(
      `${SITE_ORIGIN}/services?x=1#quote`,
    );
    expect(normalizeNavigateWealthUrl('navigatewealth.co/resources')).toBe(
      `${SITE_ORIGIN}/resources`,
    );
  });

  it('does not rewrite non-web or external URLs', () => {
    expect(normalizeNavigateWealthUrl('mailto:info@navigatewealth.co.za')).toBe(
      'mailto:info@navigatewealth.co.za',
    );
    expect(normalizeNavigateWealthUrl('https://linkedin.com/company/navigate-wealth')).toBe(
      'https://linkedin.com/company/navigate-wealth',
    );
  });

  it.each([
    ['https://navigatewealth.co/login', `${SITE_ORIGIN}/login`],
    ['http://navigatewealth.co', SITE_ORIGIN],
    ['https://www.navigatewealth.co/admin?module=tasks', `${SITE_ORIGIN}/admin?module=tasks`],
    // What a sender still has to fill in is kept to the letter.
    [
      'https://navigatewealth.co/request?id={{ .RequestId }}#now',
      `${SITE_ORIGIN}/request?id={{ .RequestId }}#now`,
    ],
    ['{{ .SigningUrl }}', '{{ .SigningUrl }}'],
    [
      'https://navigatewealth.co.attacker.test/login',
      'https://navigatewealth.co.attacker.test/login',
    ],
    ['https://goweb.fic.gov.za/', 'https://goweb.fic.gov.za/'],
    ['', ''],
  ])('puts a link to the website on www: %s', (link, expected) => {
    expect(onWww(link)).toBe(expected);
  });
});
