/**
 * Income protection is two monthly benefits, paid one after the other: the
 * temporary one first, then the permanent one. Added up they said that a
 * client needs twice what they earn.
 */
import { describe, expect, it } from 'vitest';
import { fmt, fmtCompact } from '../clientOverview/format';
import { deriveGapAnalysis } from '../clientOverview/gapAnalysis';
import { type PillarsInputs, derivePillars } from '../clientOverview/pillars';
import { incomeBenefit } from '../clientOverview/policyFields';

const need = (benefit: 'Temporary' | 'Permanent', grossNeed: number, held: number) => ({
  riskType: `incomeProtection${benefit}`,
  grossNeed,
  existingCoverTotal: held,
  netShortfall: grossNeed - held,
});
const analysis = (finalNeeds: unknown[]) => ({
  riskFnaPublished: true,
  fnaResultsMap: { risk: { finalNeeds } },
});

describe('income protection against the need', () => {
  const gap = (...finalNeeds: unknown[]) =>
    deriveGapAnalysis({
      retirementFnaPublished: false,
      medicalFnaPublished: false,
      estateFnaPublished: false,
      medicalPolicies: [],
      estatePolicies: [],
      ...analysis(finalNeeds),
    }).find((g) => g.label === 'Income Protection');

  it('is judged by the benefit that is worst covered, never by the sum', () => {
    expect(gap(need('Temporary', 30_000, 10_000), need('Permanent', 28_000, 13_000))).toMatchObject(
      {
        status: 'gap',
        current: `${fmt(10_000)} a month`,
        recommended: `${fmt(30_000)} a month (FNA recommended)`,
        detail: `Shortfall: ${fmt(20_000)} a month`,
      },
    );
    expect(gap(need('Temporary', 30_000, 30_000), need('Permanent', 28_000, 0))).toMatchObject({
      status: 'gap',
      current: 'None',
      detail: `Shortfall: ${fmt(28_000)} a month`,
    });
  });

  it('is in order once both benefits cover their need', () => {
    expect(gap(need('Temporary', 30_000, 30_000), need('Permanent', 28_000, 28_000))).toMatchObject(
      { status: 'good', current: `${fmt(30_000)} a month` },
    );
    expect(gap()).toBeUndefined();
  });

  it('stands on the area’s card beside the need it is measured against', () => {
    const Icon = () => null;
    const base: PillarsInputs = {
      gapAnalysis: [],
      fnaStatuses: [],
      fnaResultsMap: {},
      riskFnaPublished: false,
      medicalFnaPublished: false,
      retirementFnaPublished: false,
      riskPolicies: [],
      medicalPolicies: [],
      retirementPolicies: [],
      investmentPolicies: [],
      estatePolicies: [],
      totalLifeCover: 0,
      totalDisability: 0,
      totalSevereIllness: 0,
      totalIncomeProtection: 35_000,
      totalRiskPremium: 0,
      totalMedicalPremium: 0,
      retirementCurrentValue: 0,
      totalRetirementPremium: 0,
      investmentCurrentValue: 0,
      totalInvestmentPremium: 0,
      grossMonthly: 0,
      retirementSavingsRate: 0,
      dependants: [],
      icons: { risk: Icon, medical: Icon, retirement: Icon, investment: Icon, estate: Icon },
    };
    const card = (inputs: Partial<PillarsInputs>) =>
      derivePillars({ ...base, ...inputs })[0].metrics.find((m) => m.label === 'Income Protection');
    expect(card({})).toMatchObject({
      value: `${fmtCompact(35_000)}/m`,
      recommended: undefined,
      highlight: false,
    });
    const needs = [need('Temporary', 35_000, 35_000), need('Permanent', 30_000, 18_000)];
    expect(card(analysis(needs))).toMatchObject({
      value: `${fmtCompact(18_000)}/m`,
      recommended: `${fmtCompact(30_000)}/m`,
      highlight: true,
    });
  });
});

describe('what a client’s cover pays', () => {
  it('starts with the temporary benefit and names the permanent one where it differs', () => {
    expect(incomeBenefit(30_000, 20_000)).toEqual({ first: 30_000, then: 20_000 });
    expect(incomeBenefit(30_000, 30_000)).toEqual({ first: 30_000 });
    expect(incomeBenefit(30_000, 0)).toEqual({ first: 30_000 });
    expect(incomeBenefit(0, 20_000)).toEqual({ first: 20_000 });
    expect(incomeBenefit(0, 0)).toBeNull();
  });
});
