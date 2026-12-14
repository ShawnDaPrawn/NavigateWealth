/**
 * Holds the For Individuals and For Businesses pages to what the firm offers
 * and to how South African products work (GUIDELINES §23.2). The December 2026
 * review found a business portal that does not exist, professional indemnity
 * (short-term cover the firm does not advertise), "group health insurance"
 * for what is group medical aid, offshore investing sold as currency hedging,
 * and tax compliance that is done by the firm's tax partner described as the
 * firm's own. Each check below fails if one of them comes back.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMPANY } from '@/config/companyFacts';
import * as individuals from '../forIndividualsPageData';
import * as businesses from '../forBusinessesPageData';

const SOURCES = [
  'src/components/pages/forIndividualsPageData.ts',
  'src/components/pages/forBusinessesPageData.ts',
  'src/components/pages/ForIndividualsPage.tsx',
  'src/components/pages/ForBusinessesPage.tsx',
  'src/site/pages/NavigatorForIndividualsPage.tsx',
  'src/site/pages/NavigatorForBusinessesPage.tsx',
  'src/site/sections/BusinessesPortal.tsx',
].map((path) => ({ path, text: readFileSync(path, 'utf8').replace(/\s+/g, ' ') }));

const RETIRED = [
  /business portal/i,
  /real-time insights/i,
  /compliance reporting/i,
  /professional indemnity/i,
  /group health insurance/i,
  /currency hedging/i,
  /state-of-the-art/i,
  /cutting-edge/i,
  /best product fit/i,
  /proven investment/i,
  /corporate treasury/i,
  /minimi[sz]e (your )?(tax )?liability/i,
];

const cardText = (list: readonly { description: string; features: readonly string[] }[]) =>
  list.map((s) => [s.description, ...s.features].join(' ')).join(' ');

describe('For Individuals and For Businesses accuracy', () => {
  it.each(RETIRED.map((re) => [re]))('no page says %s', (re) => {
    for (const { path, text } of SOURCES) expect(text, path).not.toMatch(re);
  });

  it('credits tax returns and SARS compliance to the tax partner', () => {
    for (const list of [individuals.services, businesses.services]) {
      const tax = list.find((s) => s.link === '/tax-planning')!;
      expect(tax.description).toContain(COMPANY.taxPartner);
    }
  });

  it('lists only the business cover the Risk Management page offers', () => {
    const risk = businesses.services.find((s) => s.link === '/risk-management')!;
    const riskPage = readFileSync('src/components/pages/RiskManagementPage.tsx', 'utf8');
    expect(risk.features).toEqual([
      'Buy & sell cover',
      'Key person cover',
      'Contingent liability cover',
    ]);
    for (const name of ['Buy & Sell', 'Key Person', 'Contingent Liability']) {
      expect(riskPage).toContain(name);
    }
  });

  it('calls employer medical cover medical aid, not health insurance', () => {
    expect(cardText(businesses.services)).toContain('Group medical aid');
    expect(cardText(businesses.services)).not.toMatch(/health insurance/i);
  });

  it('offers individuals the retirement products an individual holds', () => {
    const retirement = individuals.services.find((s) => s.link === '/retirement-planning')!;
    expect(retirement.features).toEqual([
      'Retirement annuities',
      'Preservation funds',
      'Living annuities',
    ]);
  });
});
