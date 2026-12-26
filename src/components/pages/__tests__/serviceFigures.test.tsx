/**
 * The service pages and their FAQs quote this tax year's figures.
 * ===============================================================
 *
 * In December 2026 the owner found the public service pages still quoting the
 * 2025/26 limits (a R36,000 tax-free savings limit, a R350,000 retirement
 * deduction cap, a R40,000 capital gains exclusion), nine months after the
 * Budget changed them, beside statements that were wrong whatever the year:
 * income protection "up to 75% of gross income" (it is up to 100% of net
 * income, and has been since the benefit became tax-free in March 2015),
 * "tax-deductible" medical scheme contributions (they earn a tax credit),
 * "group discounts" on medical aid (a scheme may not charge a group less),
 * and retirement fund rules from before the two-pot system.
 *
 * The pages read their figures from the tax-year table through
 * `servicePageFigures.ts`. The FAQ answers are JSON, which the SEO build
 * script reads too, so they cannot import the table and are checked here
 * against it instead. After a Budget, a failure in this file names the answer
 * to reword.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import faqData from '../../seo/faqs.json';
import { TAX_YEAR } from '../../../shared/tax/taxYear';
import {
  SERVICE_FIGURES,
  percent,
  rand,
  randMillions,
  retirementDeductionNote,
} from '../servicePageFigures';

vi.mock('../../../site/design', () => ({
  SITE_DESIGN: 'navigator',
  resolveSiteDesign: () => 'navigator',
}));

// jsdom has no element scrolling.
Element.prototype.scrollTo = () => {};

const PAGES_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const SERVICE_PAGES = [
  'FinancialPlanningPage.tsx',
  'RiskManagementPage.tsx',
  'MedicalAidPage.tsx',
  'RetirementPlanningPage.tsx',
  'InvestmentManagementPage.tsx',
  'EmployeeBenefitsPage.tsx',
  'TaxPlanningPage.tsx',
  'EstatePlanningPage.tsx',
];

const pageSource = (file: string) => readFileSync(join(PAGES_DIR, file), 'utf8');

type FaqKey = keyof typeof faqData;

function answer(key: FaqKey, questionStart: string): string {
  const matches = faqData[key].filter((faq) => faq.question.startsWith(questionStart));
  expect(matches, `${key}: "${questionStart}"`).toHaveLength(1);
  return matches[0].answer;
}

const allFaqText = Object.values(faqData)
  .flat()
  .map((faq) => `${faq.question}\n${faq.answer}`)
  .join('\n');

afterEach(() => {
  cleanup();
  document.getElementById('seo-structured-data')?.remove();
});

describe('the figures the service pages quote', () => {
  it('formats rand amounts, millions and rates the way the pages print them', () => {
    expect(rand(46_000)).toBe('R46,000');
    expect(rand(1_500_000)).toBe('R1,500,000');
    expect(randMillions(2_000_000)).toBe('R2 million');
    expect(randMillions(3_500_000)).toBe('R3.5 million');
    expect(percent(0.275)).toBe('27.5%');
    expect(percent(0.3 * 0.4)).toBe('12%');
  });

  it('come from the tax-year table', () => {
    expect(SERVICE_FIGURES.tfsaAnnualLimit).toBe(rand(TAX_YEAR.taxFreeSavings.annualLimit));
    expect(SERVICE_FIGURES.tfsaLifetimeLimit).toBe(rand(TAX_YEAR.taxFreeSavings.lifetimeLimit));
    expect(SERVICE_FIGURES.retirementDeductionCap).toBe(
      rand(TAX_YEAR.retirementFundDeduction.annualCap),
    );
    expect(SERVICE_FIGURES.livingAnnuityMinDrawdown).toBe(
      percent(TAX_YEAR.livingAnnuity.minDrawdown),
    );
    expect(SERVICE_FIGURES.livingAnnuityMaxDrawdown).toBe(
      percent(TAX_YEAR.livingAnnuity.maxDrawdown),
    );
  });

  // A figure typed into a page is a figure the next Budget leaves behind.
  it('are not typed into any service page', () => {
    const typed = [
      rand(TAX_YEAR.taxFreeSavings.annualLimit),
      rand(TAX_YEAR.taxFreeSavings.lifetimeLimit),
      rand(TAX_YEAR.retirementFundDeduction.annualCap),
      rand(TAX_YEAR.capitalGains.annualExclusion),
      rand(TAX_YEAR.donationsTax.annualExemption),
      // Last year's, which is what the pages carried.
      'R36,000',
      'R350,000',
    ];
    for (const file of SERVICE_PAGES) {
      const source = pageSource(file);
      for (const figure of typed) {
        expect(source.includes(figure), `${file} types in ${figure}`).toBe(false);
      }
    }
  });
});

// The client portal and the article prompts went on quoting R350,000 and R36,000
// after the public pages were fixed: the check above only reads the public pages.
describe('the other places that quote the limits', () => {
  it('tell a client the rule for the deduction, not an amount left over', () => {
    const note = retirementDeductionNote(60_000);
    expect(note).toContain(`${rand(60_000)} a year`);
    expect(note).toContain(percent(TAX_YEAR.retirementFundDeduction.rate));
    expect(note).toContain(`maximum of ${rand(TAX_YEAR.retirementFundDeduction.annualCap)} a year`);
  });

  it('do not type the deduction cap into a portal screen', () => {
    for (const file of [
      'TaxPlanningDashboardPage.tsx',
      'RetirementPlanningDashboardPage.tsx',
      'portfolio/components/InsightsSection.tsx',
    ]) {
      expect(pageSource(file), file).not.toMatch(/350_?000|430_?000|R\s?\d{3}k/);
    }
  });

  // The prompts ship inside the Edge Function, which cannot import the table.
  it("give the article prompts this year's figures", () => {
    const prompts = readFileSync(
      resolve(PAGES_DIR, '../../supabase/functions/server/auto-content-pipelines.ts'),
      'utf8',
    );
    const { taxFreeSavings, retirementFundDeduction } = TAX_YEAR;
    expect(prompts).toContain(`capped at ${rand(retirementFundDeduction.annualCap)}`);
    expect(prompts).toContain(`Maximise Your ${rand(taxFreeSavings.annualLimit)} Allowance`);
    expect(prompts).toContain(`Annual ${rand(taxFreeSavings.annualLimit)} and lifetime`);
  });
});

describe('the service pages, as rendered', () => {
  it("Investment Management states this year's tax-free savings limits", async () => {
    const { InvestmentManagementPage } = await import('../InvestmentManagementPage');
    render(
      <MemoryRouter initialEntries={['/investment-management']}>
        <InvestmentManagementPage />
      </MemoryRouter>,
    );
    await screen.findByRole('heading', { level: 1 });
    const text = document.body.textContent ?? '';
    expect(text).toContain(`${SERVICE_FIGURES.tfsaAnnualLimit} annual contribution limit`);
    expect(text).toContain(`${SERVICE_FIGURES.tfsaLifetimeLimit} lifetime contribution limit`);
    expect(text).not.toContain('R36,000');
  });

  it('Risk Management states income protection as a share of net income', async () => {
    const { RiskManagementPage } = await import('../RiskManagementPage');
    render(
      <MemoryRouter initialEntries={['/risk-management']}>
        <RiskManagementPage />
      </MemoryRouter>,
    );
    await screen.findByRole('heading', { level: 1 });
    const text = document.body.textContent ?? '';
    expect(text).toContain('Up to 100% of net (after-tax) monthly income');
    expect(text).not.toMatch(/75%/);
    expect(text).not.toMatch(/gross/i);
  });

  it("Retirement Planning states this year's deduction cap and the two-pot rules", async () => {
    const { RetirementPlanningPage } = await import('../RetirementPlanningPage');
    render(
      <MemoryRouter initialEntries={['/retirement-planning']}>
        <RetirementPlanningPage />
      </MemoryRouter>,
    );
    await screen.findByRole('heading', { level: 1 });
    const text = document.body.textContent ?? '';
    expect(text).toContain(`Annual tax deduction up to ${SERVICE_FIGURES.retirementDeductionCap}`);
    expect(text).toContain('two-pot');
    expect(text).not.toContain('R350,000');
    expect(text).not.toContain('Full benefit access at retirement');
  });
});

describe('the FAQ answers', () => {
  const { taxFreeSavings, retirementFundDeduction, capitalGains, estateDuty, donationsTax } =
    TAX_YEAR;

  it('give the tax-free savings limits', () => {
    const text = answer('investment-management', 'How much can I invest in a Tax Free Savings');
    expect(text).toContain(`${rand(taxFreeSavings.annualLimit)} per tax year`);
    expect(text).toContain(`lifetime limit of ${rand(taxFreeSavings.lifetimeLimit)}`);
    expect(text).toContain(`taxed at ${percent(taxFreeSavings.excessPenaltyRate)}`);
  });

  it('give the retirement fund deduction, wherever it is quoted', () => {
    const quoted = [
      answer('retirement-planning', 'What is a retirement annuity'),
      answer('tax-planning', 'What tax deductions are available'),
    ];
    for (const text of quoted) {
      expect(text).toContain(percent(retirementFundDeduction.rate));
      expect(text).toContain(`capped at ${rand(retirementFundDeduction.annualCap)}`);
    }
  });

  it('give the capital gains exclusions and inclusion rates', () => {
    const text = answer('tax-planning', 'How is capital gains tax calculated');
    expect(text).toContain(`first ${rand(capitalGains.annualExclusion)} of capital gains`);
    expect(text).toContain(
      `first ${randMillions(capitalGains.primaryResidenceExclusion)} of the gain on a primary residence`,
    );
    expect(text).toContain(`${percent(capitalGains.inclusionRate.individual)} of the net gain`);
    expect(text).toContain(`for companies, ${percent(capitalGains.inclusionRate.company)}`);
  });

  it('give the estate duty rates, the abatement and the donations exemption', () => {
    const text = answer('tax-planning', 'What is estate duty');
    expect(text).toContain(`${percent(estateDuty.rate)} on the first`);
    expect(text).toContain(randMillions(estateDuty.higherRateAbove));
    expect(text).toContain(`${percent(estateDuty.higherRate)} above that`);
    expect(text).toContain(`${randMillions(estateDuty.abatement)} abatement`);
    expect(text).toContain(`${rand(donationsTax.annualExemption)} a year`);
  });

  it('give the offshore allowances and the two-pot minimum', () => {
    const offshore = answer('investment-management', 'What are the benefits of offshore investing');
    expect(offshore).toContain(randMillions(TAX_YEAR.exchangeControl.singleDiscretionaryAllowance));
    expect(offshore).toContain(randMillions(TAX_YEAR.exchangeControl.foreignInvestmentAllowance));

    const changingJobs = answer('retirement-planning', 'What happens to my pension fund');
    expect(changingJobs).toContain(`minimum ${rand(TAX_YEAR.twoPot.minWithdrawal)}`);
  });

  it('describe the living annuity drawdown band and the endowment rate', () => {
    const annuity = answer(
      'retirement-planning',
      'What is the difference between a living annuity',
    );
    expect(annuity).toContain(percent(TAX_YEAR.livingAnnuity.minDrawdown));
    expect(annuity).toContain(percent(TAX_YEAR.livingAnnuity.maxDrawdown));

    const endowment = answer(
      'investment-management',
      'What is the difference between an endowment',
    );
    expect(endowment).toContain(`flat ${percent(TAX_YEAR.endowmentWrapperRate)}`);
  });

  it('state income protection as a share of net income, paid tax-free', () => {
    const text = answer('risk-management', 'What is the difference between disability cover');
    expect(text).toContain('100% of your net (after-tax) income');
    expect(text).toContain('paid tax-free');
  });
});

describe('statements that were wrong, and stay out', () => {
  const retired: Array<[RegExp, string]> = [
    [/75% of (your )?(gross|annual)/i, 'income protection or disability as 75% of gross income'],
    [/up to 75%/i, 'a 75% income protection limit'],
    [/employer[- ]negotiat/i, 'negotiated medical aid premiums'],
    [/preferential group rates/i, 'preferential medical aid rates'],
    [/bypass(es)? your estate/i, 'endowment proceeds bypassing the estate'],
    [/tax-free withdrawals after/i, 'tax-free endowment withdrawals after five years'],
    [/maximum 30% CGT/i, 'a 30% capital gains rate in an endowment'],
    [/no prescribed minimum pension/i, 'a living annuity with no minimum drawdown'],
    [/full benefit access/i, 'provident funds paying out in full'],
    [/inflation-beating/i, 'a promised investment return'],
    [/superior growth/i, 'a promised investment return'],
  ];

  it.each(SERVICE_PAGES)('%s', (file) => {
    const source = pageSource(file);
    for (const [pattern, what] of retired) {
      expect(pattern.test(source), `${file} states ${what}`).toBe(false);
    }
  });

  it('the FAQ answers', () => {
    for (const [pattern, what] of retired) {
      expect(pattern.test(allFaqText), `an FAQ states ${what}`).toBe(false);
    }
    expect(allFaqText).not.toMatch(/R36,000|R350,000|R40,000/);
  });

  // Group risk cover and group retirement annuities are priced for the group;
  // a medical scheme's contributions, by law, are not.
  it('medical aid is not sold on a group discount', () => {
    expect(pageSource('MedicalAidPage.tsx')).not.toMatch(/group (discount|rate)/i);
    expect(answer('medical-aid', 'Can my employer provide medical aid')).toContain(
      'there is no group discount',
    );
  });

  it('medical scheme contributions are a tax credit, not a deduction', () => {
    expect(pageSource('MedicalAidPage.tsx')).not.toMatch(/tax-deductible/i);
    expect(answer('tax-planning', 'What tax deductions are available')).toContain(
      'tax credits rather than deductions',
    );
  });
});
