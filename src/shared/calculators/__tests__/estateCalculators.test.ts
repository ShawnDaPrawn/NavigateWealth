/**
 * The estate calculators, checked against figures worked out by hand from the
 * 2026/27 estate duty, capital gains and donations tax rules.
 */
import { describe, expect, it } from 'vitest';
import { estateDutyCalculator as duty } from '../estate/estateDuty';
import {
  coverToCloseShortfall,
  estateLiquidityCalculator as liquidity,
} from '../estate/estateLiquidity';
import { estateDutyOn, executorFee, summariseEstate } from '../estate/estateMaths';
import { compareTrust, trustComparisonCalculator as trust } from '../estate/trustComparison';
import { visibleFields, type CalculatorResult } from '../types';

const figure = (result: CalculatorResult, label: string) => {
  const found = result.figures.find((f) => f.label.startsWith(label));
  if (!found) throw new Error(`No figure "${label}"`);
  return found.value;
};
const row = (result: CalculatorResult, table: number, label: string) => {
  const found = result.tables[table].rows.find((r) => String(r[0]).startsWith(label));
  if (!found) throw new Error(`No row "${label}"`);
  return found;
};

describe('estate maths', () => {
  it('charges 20% to R30 million and 25% above', () => {
    expect(estateDutyOn(10_000_000).total).toBe(2_000_000);
    expect(estateDutyOn(40_000_000)).toEqual({
      atLowerRate: 6_000_000,
      atHigherRate: 2_500_000,
      total: 8_500_000,
    });
    expect(estateDutyOn(-5).total).toBe(0);
  });

  it('adds VAT to the executor’s fee', () => {
    expect(executorFee(1_000_000, 3.5)).toBeCloseTo(40_250, 6);
  });

  it('caps a ported abatement at one abatement, and a bequest at the net estate', () => {
    const estate = summariseEstate({
      assets: 10_000_000,
      policiesToBeneficiaries: 0,
      liabilities: 0,
      otherCosts: 0,
      executorFeePercent: 0,
      deductibleBequests: 50_000_000,
      portedAbatement: 9_000_000,
    });
    expect(estate.abatement).toBe(7_000_000);
    expect(estate.bequestDeduction).toBe(10_000_000);
    expect(estate.duty.total).toBe(0);
  });
});

describe('estate duty', () => {
  it('works a R14 million estate by hand', () => {
    // Executor: R12,000,000 × 3.5% = R420,000 + 15% VAT = R483,000.
    // Net: 14,000,000 − 1,500,000 − 100,000 − 483,000 = R11,917,000.
    // Dutiable: less R3,500,000 = R8,417,000; duty at 20% = R1,683,400.
    const result = duty.compute(duty.defaults);
    expect(row(result, 0, "Less: executor's fee")[1]).toBeCloseTo(-483_000, 6);
    expect(row(result, 0, 'Net estate')[1]).toBeCloseTo(11_917_000, 6);
    expect(figure(result, 'Dutiable estate')).toBeCloseTo(8_417_000, 6);
    expect(figure(result, 'Estate duty')).toBeCloseTo(1_683_400, 6);
    expect(figure(result, 'Left for heirs')).toBeCloseTo(11_917_000 - 1_683_400, 6);
    expect(figure(result, 'Costs of winding up')).toBeCloseTo(583_000, 6);
  });

  it('defers the duty on what is left to a spouse', () => {
    const result = duty.compute({ ...duty.defaults, toSpouse: 20_000_000 });
    expect(figure(result, 'Estate duty')).toBe(0);
    expect(result.headline).toContain('No estate duty is payable');
    // The deduction stops at the net estate.
    expect(row(result, 0, 'Less: left to a surviving spouse')[1]).toBeCloseTo(-11_917_000, 6);
  });

  it('adds a first-dying spouse’s unused abatement', () => {
    const result = duty.compute({ ...duty.defaults, portedAbatement: 3_500_000 });
    expect(figure(result, 'Dutiable estate')).toBeCloseTo(4_917_000, 6);
    expect(duty.problem({ ...duty.defaults, portedAbatement: 4_000_000 })).toMatch(/R3,500,000/);
  });

  it('shows the 25% tier only when the estate reaches it', () => {
    const small = duty.compute(duty.defaults);
    expect(small.tables[0].rows.some((r) => String(r[0]).includes('25%'))).toBe(false);
    const large = duty.compute({ ...duty.defaults, assets: 60_000_000, executorFeePercent: 0 });
    // Net 62,000,000 − 1,600,000 = 60,400,000; dutiable 56,900,000.
    expect(figure(large, 'Estate duty')).toBeCloseTo(6_000_000 + 26_900_000 * 0.25, 6);
    expect(large.tables[0].rows.some((r) => String(r[0]).includes('25%'))).toBe(true);
  });

  it('says when the estate is insolvent', () => {
    const result = duty.compute({ ...duty.defaults, liabilities: 20_000_000 });
    expect(figure(result, 'Estate duty')).toBe(0);
    expect(result.notes.join(' ')).toContain('insolvent');
  });
});

describe('estate liquidity', () => {
  it('works the shortfall by hand', () => {
    // Estate with cover R13,000,000. Executor 13,000,000 × 4.025% = R523,250.
    // Net 13,000,000 − 2,900,000 − 150,000 − 523,250 = R9,426,750;
    // dutiable R5,926,750; duty R1,185,350.
    // Needs 2,500,000 + 400,000 + 150,000 + 523,250 + 1,185,350 = R4,758,600.
    const result = liquidity.compute(liquidity.defaults);
    expect(figure(result, 'Estate duty')).toBeCloseTo(1_185_350, 6);
    expect(figure(result, 'Cash the estate must find')).toBeCloseTo(4_758_600, 6);
    expect(figure(result, 'Cash the estate has')).toBe(2_500_000);
    expect(figure(result, 'Cash shortfall')).toBeCloseTo(2_258_600, 6);
    expect(row(result, 0, 'Total')[1]).toBeCloseTo(4_758_600, 6);
  });

  it('grosses the cover up for the fee and the duty it attracts', () => {
    // Each rand of cover loses 4.025% to the executor and 20% of the rest to duty.
    const expected = 2_258_600 / ((1 - 0.04025) * (1 - 0.2));
    expect(coverToCloseShortfall(liquidity.defaults)).toBeCloseTo(expected, 0);
    const result = liquidity.compute(liquidity.defaults);
    expect(figure(result, 'Life cover to close the gap')).toBeCloseTo(expected, 0);
    // With that cover in place the estate balances.
    const closed = liquidity.compute({
      ...liquidity.defaults,
      lifeCoverToEstate: liquidity.defaults.lifeCoverToEstate + expected,
    });
    expect(figure(closed, 'Cash shortfall')).toBeLessThan(1);
  });

  it('reports a surplus and asks for no cover', () => {
    const result = liquidity.compute({ ...liquidity.defaults, liquidAssets: 8_000_000 });
    // The same label as a shortfall, so two saved scenarios line up row by row.
    expect(figure(result, 'Cash shortfall')).toBe(0);
    expect(result.figures[0].meta).toBe('A surplus of R4,241,400');
    expect(figure(result, 'Life cover to close the gap')).toBe(0);
    expect(result.headline).toContain('a surplus of');
  });

  it('does not count more cash than the estate holds', () => {
    expect(liquidity.problem({ ...liquidity.defaults, liquidAssets: 13_000_000 })).toMatch(
      /cannot be more/,
    );
  });
});

describe('trust or personal ownership', () => {
  it('charges 25% on deemed donations once they pass R30 million in total', () => {
    // R50m at 8.25% is R4,125,000 a year, R3,975,000 after the exemption:
    // R79.5m over 20 years. 20% of R30m plus 25% of R49.5m.
    const at = compareTrust({ ...trust.defaults, assetValue: 50_000_000 }, 20);
    expect(at.trust.donationsTax).toBe(6_000_000 + 12_375_000);
    // Below the mark, 20% throughout.
    expect(compareTrust(trust.defaults, 20).trust.donationsTax).toBe(1_050_000);
  });

  it('applies upper-tier duty to both the asset and the outstanding loan above R30m', () => {
    const values = {
      ...trust.defaults,
      assetValue: 25_000_000,
      baseCost: 15_000_000,
      growth: 3.5,
      years: 15,
    };
    const result = trust.compute(values);
    expect(figure(result, 'Saving in a trust')).toBe(96_698);
    expect(result.tables[1].rows[14][4]).toBe(96_698);
    const loan = compareTrust({ ...values, assetValue: 40_000_000 }, 15).trust;
    // R40m loan less the executor's R1.61m fee. Duty above R30m is 25%.
    expect(loan.estateDuty).toBe(6_000_000 + 8_390_000 * 0.25);
  });

  it('works both routes after 20 years by hand', () => {
    const value = 5_000_000 * Math.pow(1.08, 20);
    // Own name: CGT on death at 40% × 45%, executor 4.025%, duty 20% of the rest.
    // Each tax and fee is carried in whole rands.
    const deathTax = Math.round((value - 3_000_000 - 440_000) * 0.18);
    const fee = Math.round(value * 0.04025);
    const estateDuty = Math.round((value - deathTax - fee) * 0.2);
    // Trust: CGT on the sale now, s7C donations tax, running costs, and the
    // R5 million loan in the estate.
    const transferTax = (2_000_000 - 50_000) * 0.18;
    const donations = (5_000_000 * 0.0825 - 150_000) * 0.2 * 20;
    const loanFee = 5_000_000 * 0.04025;
    const loanDuty = (5_000_000 - loanFee) * 0.2;

    const at = compareTrust(trust.defaults, 20);
    expect(at.assetValue).toBeCloseTo(value, 4);
    expect(at.personal.total).toBeCloseTo(deathTax + fee + estateDuty, 4);
    expect(transferTax).toBeCloseTo(351_000, 6);
    expect(at.trust.transferTax).toBeCloseTo(transferTax, 6);
    expect(at.trust.donationsTax).toBeCloseTo(1_050_000, 6);
    expect(at.trust.donationsTax).toBeCloseTo(donations, 6);
    expect(at.trust.total).toBeCloseTo(351_000 + 1_050_000 + 500_000 + loanFee + loanDuty, 4);

    const result = trust.compute(trust.defaults);
    expect(figure(result, 'Saving in a trust')).toBeCloseTo(at.personal.total - at.trust.total, 4);
    expect(figure(result, 'Asset value at the end')).toBeCloseTo(at.assetValue, 4);
    expect(result.tables[1].rows).toHaveLength(20);
    expect(row(result, 0, 'Total')[1]).toBeCloseTo(at.personal.total, 4);
    expect(row(result, 0, 'Total')[2]).toBeCloseTo(at.trust.total, 4);
  });

  it('finds the year from which the trust stays ahead', () => {
    const result = trust.compute(trust.defaults);
    const from = figure(result, 'Trust ahead from year');
    const rows = result.tables[1].rows;
    expect(rows[from - 1][4]).toBeGreaterThan(0);
    if (from > 1) expect(rows[from - 2][4]).toBeLessThanOrEqual(0);
    for (const r of rows.slice(from - 1)) expect(r[4]).toBeGreaterThan(0);
  });

  it('charges no donations tax when the trust pays interest, and hides the rate', () => {
    const values = { ...trust.defaults, interestCharged: true };
    expect(compareTrust(values, 10).trust.donationsTax).toBe(0);
    expect(visibleFields(trust.fields, values).map((f) => f.key)).not.toContain('officialRate');
    expect(visibleFields(trust.fields, trust.defaults).map((f) => f.key)).toContain('officialRate');
    // A hidden rate cannot block the calculation.
    expect(trust.problem({ ...values, officialRate: 900 })).toBeNull();
  });

  it('writes one year as one year', () => {
    const result = trust.compute({ ...trust.defaults, years: 1 });
    expect(result.headline).toContain('After 1 year the asset');
    expect(result.tables[0].title).toBe('The two routes after 1 year');
  });

  it('says so when the trust costs more', () => {
    const result = trust.compute({ ...trust.defaults, growth: 0, years: 5 });
    expect(figure(result, 'Saving in a trust')).toBeLessThan(0);
    expect(result.figures[0].meta).toBe('The trust costs more');
    expect(result.headline).toContain('the trust costs');
    expect(result.figures.some((f) => f.label.startsWith('Trust ahead'))).toBe(false);
  });
});
