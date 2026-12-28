import { expect, it } from 'vitest';
import { QUOTE_SERVICES } from '../../pages/quote/constants';
import { getQuoteServiceContactSEO } from '../seo-config';

it('titles every "your details" step of a quote in good English', () => {
  const titles = QUOTE_SERVICES.map((service) => getQuoteServiceContactSEO(service.id).title);
  expect(titles).toContain('Request a Risk Management Quote | Navigate Wealth');
  expect(titles).toContain('Request an Estate Planning Quote | Navigate Wealth');
  expect(titles.filter((title) => /\ba [AEIOU]/.test(title))).toEqual([]);
});
