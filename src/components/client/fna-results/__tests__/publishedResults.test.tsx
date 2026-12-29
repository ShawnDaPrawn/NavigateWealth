import type { ComponentProps } from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TaxPlanningCalculationService } from '../../../admin/modules/tax-planning-fna/services/taxPlanningCalculationService';
import type { TaxPlanningInputs } from '../../../admin/modules/tax-planning-fna/types';
import { ClientFNAView } from '../../ClientFNAView';

const { getFNA } = vi.hoisted(() => ({ getFNA: vi.fn() }));
vi.mock('@/services/fna-api', async (original) => ({
  ...(await original<typeof import('@/services/fna-api')>()),
  getFNA,
}));

// Exercise the client entry point with both current and historical API records.
async function published(type: ComponentProps<typeof ClientFNAView>['fnaType'], data: object) {
  getFNA.mockResolvedValueOnce({ version: 2, updatedAt: '2026-04-01', ...data });
  const { container } = render(<ClientFNAView fnaType={type} clientId="test-client" />);
  await screen.findByText('Published Analysis');
  return (container.textContent ?? '').replace(/\s+/g, ' ');
}

function expectValue(label: string, value: string) {
  expect(screen.getByText(label).nextElementSibling?.textContent?.replace(/\s+/g, ' ')).toBe(value);
}

describe('risk cover', () => {
  const cover = {
    label: 'Income benefit',
    riskType: 'incomeProtectionTemporary',
    grossNeed: 8000,
    existingCoverPersonal: 10000,
    existingCoverGroup: 0,
    existingCoverTotal: 10000,
    netShortfall: 0,
    finalRecommendedCover: 0,
  };

  it('explains the monthly excess and keeps the calculation details and disclosures', async () => {
    const report = await published('risk', {
      publishedAt: '2026-03-28',
      inputData: { currentAge: 45, retirementAge: 66, dependants: [{}], netMonthlyIncome: 24000 },
      calculations: { metadata: { calculatedAt: '2026-03-27', systemVersion: 'IPA-4' } },
      finalNeeds: [
        {
          ...cover,
          isOverinsured: true,
          overinsuredAmount: 2000,
          assumptions: ['Income held constant'],
          riskNotes: ['Verify waiting period'],
        },
      ],
      complianceDisclaimers: ['Subject to underwriting'],
    });
    expectValue('Excess Cover', 'R2,000/mo');
    expect(report).toContain('R10,000/mo exceeds your calculated need by R2,000/mo');
    expect(report).not.toContain('Adequate');
    expect(report).toContain('Income held constant');
    expect(report).toContain('Verify waiting period');
    expect(report).toContain('Subject to underwriting');
  });

  it.each([
    ['life', 8000, 'Adequate', 'R0'],
    ['incomeProtectionPermanent', 6000, 'Shortfall', 'R2,000/mo'],
    ['disability', 0, 'Shortfall', 'R8,000'],
  ] as const)(
    'separates group cover from the remaining %s need',
    async (riskType, existing, status, amount) => {
      const report = await published('risk', {
        inputData: { dependants: [] },
        calculations: {},
        finalNeeds: [
          {
            ...cover,
            riskType,
            existingCoverGroup: existing,
            existingCoverTotal: existing,
            existingCoverPersonal: 0,
            netShortfall: 8000 - existing,
            finalRecommendedCover: 8000 - existing,
            assumptions: [],
            riskNotes: [],
          },
        ],
      });
      expectValue('Recommended Cover', amount);
      expect(
        screen.getByRole('heading', { name: cover.label }).parentElement?.textContent,
      ).toContain(status);
      expect(report.includes('Existing Cover Breakdown')).toBe(existing > 0);
      expect(report).not.toContain('Overinsurance Identified');
    },
  );

  it('shows an empty recommendation distinctly from adequate insurance', async () => {
    const text = await published('risk', {
      inputData: {},
      calculations: {},
      finalNeeds: [],
      complianceDisclaimers: [],
    });
    expect(text).toContain('No cover recommendations available');
    expect(text).not.toContain('Adequate');
  });
});

describe('medical cover', () => {
  const recommendation = {
    recommendedInHospitalCover: 'Network only',
    msaRecommended: true,
    gapCoverRecommended: true,
    recommendedDependents: 'Main member',
    ljpBand: 'Low',
  };
  it('honours explicit false recommendations and ignores empty overrides', async () => {
    const report = await published('medical', {
      adjustments: {
        hospitalCoverOverride: 'Any hospital',
        msaOverride: false,
        gapCoverOverride: false,
        dependentsOverride: 'Whole family',
        ljpBandOverride: '',
      },
      results: { ...recommendation, rationale: { hospital: 'No local network', msa: '' } },
    });
    expectValue('In-Hospital Cover', 'Any hospital');
    expectValue('Medical Savings Account', 'Not needed');
    expectValue('Members to Cover', 'Whole family');
    expectValue('Late Joiner Penalty', 'Low');
    expectValue('Gap Cover', 'Optional');
    expect(report).toContain('No local network');
    expect(report).not.toContain('Network only');
  });

  it('keeps assessed cover when a legacy flag is not boolean', async () => {
    await published('medical', { adjustments: { msaOverride: 'no' }, results: recommendation });
    expectValue('Gap Cover', 'Recommended');
    expectValue('Medical Savings Account', 'Recommended');
    expectValue('Members to Cover', 'Main member');
  });

  it('distinguishes unassessed gap cover from an optional recommendation', async () => {
    await published('medical', { results: { recommendedInHospitalCover: 'Basic' } });
    expect(screen.queryByText('Gap Cover')).toBeNull();
    expectValue('Medical Savings Account', 'Not needed');
  });

  it('links the current plan, chronic costs and affordability to the recommended changes', async () => {
    const report = await published('medical', {
      inputs: {
        clientAge: 51,
        dependants: [{}],
        currentPlan: {
          planType: 'saver',
          dependantsCovered: 1,
          hospitalBenefitLevel: 200,
          hasMedicalSavingsAccount: true,
          msaAmountAnnual: 3500,
          chronicCoverLevel: 'basic',
          hasGapCover: true,
          gapCoverProvider: 'Example Cover',
          gapCoverType: 'Plus',
          gapCoverMonthlyPremium: 145,
        },
        healthNeeds: { chronicConditions: ['Asthma'], chronicMedicationCostMonthly: 300 },
      },
      results: {
        hospitalCover: {
          requiredTier: 3,
          requiredTierRationale: 'Specialist risk',
          gapCoverNecessity: 'high',
          gapCoverRationale: 'Tariff gap',
          recommendations: ['Change tier'],
        },
        dayToDayCare: {
          expectedAnnualGPCost: 400,
          expectedAnnualSpecialistCost: 0,
          expectedAnnualDentistCost: 0,
          expectedAnnualOptometryCost: 0,
          expectedAnnualOtherCosts: 0,
          expectedAnnualChronicMedication: 3600,
          totalExpectedDayToDayCost: 4000,
          currentMSAAllowance: 3500,
          projectedOutOfPocketCost: 500,
          recommendations: ['Budget extra'],
        },
        chronicCover: {
          hasChronicConditions: true,
          chronicConditionsList: ['Asthma'],
          isPMBQualifying: true,
          identifiedGaps: ['Missing medication'],
          recommendations: ['Register chronic condition'],
        },
        affordability: {
          premiumToIncomeRatio: 17.66,
          currentTotalPremium: 3145,
          isSustainable: false,
          sustainabilityRationale: 'Over budget',
          recommendations: ['Review alternatives'],
        },
      },
    });
    expectValue('Total Monthly Premium', 'R 3 145');
    expectValue('Premium to Income Ratio', '17.7%');
    expect(report).toContain('R 145/mo');
    expect(report).toContain('1 condition');
    expect(report).toContain('R 3 600');
    expect(report).toContain('Missing medication');
    expect(report).toContain('Register chronic condition');
    expect(report).toContain('Budget extra');
    expect(report).toContain('Over budget');
    expect(report).toContain('Tariff gap');
  });

  it('shows what the adviser captured, never the blank template the server stores beside it', async () => {
    const report = await published('medical', {
      inputs: {
        // The server's template, written when the draft is created.
        clientAge: 30,
        dependants: [],
        currentPlan: { planType: 'comprehensive', hospitalBenefitLevel: 200, dependantsCovered: 1 },
        healthNeeds: { expectedGPVisitsPerYear: 4, expectedDentistVisitsPerYear: 2 },
        // What the adviser entered.
        currentAge: 58,
        spousePartner: true,
        childrenCount: 2,
        adultDependantsCount: 1,
        existingPlanType: 'Classic Saver',
        existingTotalPremium: 6400,
      },
      results: recommendation,
    });
    expectValue('Client Age', '58 years');
    expectValue('Dependants', '4');
    expectValue('Medical Scheme', 'Classic Saver');
    expectValue('Monthly Premium', 'R 6 400');
    expect(report).not.toContain('Current Medical Scheme');
    expect(report).not.toContain('Health Profile');
    expect(report).not.toContain('GP Visits/Year');
  });

  it('says a premium was not specified when the adviser captured none', async () => {
    await published('medical', {
      inputs: { currentAge: 41, existingPlanType: '', existingTotalPremium: 0 },
      results: recommendation,
    });
    expectValue('Medical Scheme', 'Not specified');
    expectValue('Monthly Premium', 'Not specified');
    expectValue('Dependants', '0');
  });

  it('omits gap advice and chronic warnings when the legacy plan is adequate', async () => {
    const report = await published('medical', {
      inputs: { currentPlan: { hasGapCover: true }, healthNeeds: { chronicConditions: [] } },
      results: {
        hospitalCover: {
          hospitalBenefitAdequacy: 'adequate',
          gapCoverNecessity: 'not-needed',
          recommendations: [],
        },
        chronicCover: {
          chronicCoverAdequacy: 'excellent',
          hasChronicConditions: false,
          identifiedGaps: [],
          recommendations: [],
        },
        affordability: {
          isSustainable: true,
          premiumToIncomeRatio: 4,
          currentTotalPremium: 1620,
          recommendations: [],
        },
      },
    });
    expectValue('Premium to Income Ratio', '4.0%');
    expect(report).toContain('Provider not specified - Standard');
    expect(report).not.toContain('Sustainability Assessment');
  });
});

describe('estate liquidity', () => {
  it('uses the recorded death balance sheet, costs including VAT and cash for an advised surplus', async () => {
    const report = await published('estate', {
      inputs: {
        familyInfo: {
          spouseName: 'Avery',
          spouseAge: 55,
          maritalStatus: 'married_in_community',
          taxResidency: 'ZA',
        },
        dependants: [{ name: 'Sam', specialNeeds: true }, { name: 'Lee' }],
        willInfo: { hasValidWill: 'yes' },
        hasTrusts: true,
        trustDetails: 'Family trust',
        assets: [
          { name: 'Home', type: 'Property', value: 800000 },
          { type: 'Investment', subType: 'Rental property', currentValue: 200000 },
          { type: 'property', currentValue: 900000, includeInEstate: false },
        ],
        liabilities: [
          { name: 'Loan', type: 'Bond', amount: 80000 },
          { description: 'Card', outstandingBalance: 5000 },
        ],
      },
      results: {
        estateValue: 8000000,
        deathBalanceSheet: {
          estateDuty: {
            dutiableEstate: 1000000,
            estimatedEstateDuty: 200000,
            lessAbatement: 7000000,
            portedAbatement: 3500000,
          },
          administrationCosts: {
            executorFees: 10000,
            executorFeesVat: 1500,
            funeralCosts: 15000,
            masterFees: 2000,
            conveyancingFees: 30000,
          },
          cgtOnDeath: { estimatedCGT: 4000 },
        },
        liquidityAnalysis: {
          liquidityAvailable: 400000,
          liquidityRequired: { liabilities: 85000, total: 347500 },
        },
        recommendations: [
          { title: 'Update trust', description: 'Review trustees', priority: 'high' },
          { recommendation: 'Review policy', priority: 'medium' },
        ],
      },
      adviserNotes: 'Discuss legacy',
    });
    expectValue('Executor Fees (3.5% + VAT)', 'R 11 500');
    expectValue('Conveyancing Fees (2 properties)', 'R 30 000');
    expectValue('Capital Gains Tax on Death', 'R 4 000');
    expectValue('Debts to Settle', 'R 85 000');
    expectValue('Liquidity Surplus', 'R 52 500');
    expect(report).not.toContain('sell assets');
    expect(report).toContain('Avery (Age 55)');
    expect(report).toContain('Special Needs');
    expect(report).toContain('Review trustees');
    expect(report).toContain('Review policy');
    expect(report).toContain('unused abatement');
  });

  it('writes the stored codes as words', async () => {
    const report = await published('estate', {
      inputs: {
        familyInfo: { fullName: 'Made-up Client', age: 60, maritalStatus: 'married_anc' },
        dependants: [],
        assets: [
          {
            type: 'property',
            subType: 'primary_residence',
            description: 'House',
            currentValue: 1,
          },
          { type: 'retirement', subType: 'ra', description: 'Fund', currentValue: 1 },
        ],
        liabilities: [{ type: 'vehicle_finance', description: 'Car', outstandingBalance: 1 }],
        lifePolicies: [{ policyType: 'group_life', sumAssured: 1, payableToEstate: true }],
      },
    });
    expectValue('Marital Status', 'Married out of community (ANC)');
    expect(report).toContain('Property - Primary residence');
    expect(report).toContain('Retirement - Retirement annuity');
    expect(report).toContain('Vehicle finance');
    expect(report).toContain('Group life');
    expect(report).not.toMatch(/[a-z]_[a-z]/);
  });

  it('shows the net estate the adviser worked out, not everything the client owns', async () => {
    const report = await published('estate', {
      inputs: {
        assets: [
          { type: 'property', currentValue: 4000000, ownershipPercentage: 50 },
          { type: 'retirement', currentValue: 5000000 },
        ],
        liabilities: [{ outstandingBalance: 500000 }],
      },
      // Half of the home, and no retirement fund.
      results: { deathBalanceSheet: { estateDuty: { grossEstate: 2000000 } } },
    });
    expect(report).toContain('Net Estate ValueR 1 500 000');
    expect(report).not.toContain('8 500 000');
    expect(report).toContain('leaves out retirement funds, a co-owner’s share');
  });

  it('counts only policies payable to the estate in an input-only estimate', async () => {
    const report = await published('estate', {
      inputs: {
        familyInfo: { spouseName: 'Jamie' },
        assets: [{ type: 'Property', currentValue: 1000000 }, {}],
        liabilities: [{}],
        assumptions: {
          spousalBequest: true,
          executorFeePercentage: 2,
          masterFeesEstimate: 1000,
          funeralCostsEstimate: 6000,
          conveyancingFeesPerProperty: 30000,
        },
        lifePolicies: [
          { payableToEstate: true, sumAssured: 45000 },
          { payableToEstate: true },
          { payableToEstate: false, sumAssured: 90000, policyType: 'Whole_Life', cededTo: 'Bank' },
        ],
      },
    });
    expectValue('Total Liquidity Required', 'R 60 000');
    expectValue('Life Cover Payable to Estate', 'R 45 000');
    expectValue('Liquidity Shortfall', 'R 15 000');
    expect(report).toContain('Nominated Beneficiary (Ceded to Bank)');
    expect(report).toContain('Will Status Unknown');
    expect(report).toContain('Spousal bequest exemption applies');
  });
});

it.each(['investment', 'tax', 'retirement'] as const)(
  'distinguishes a pending %s calculation from a zero result',
  async (type) => {
    const report = await published(type, { inputs: {}, results: null, finalResults: null });
    expect(report).toMatch(/not yet available|not yet been completed/);
    expect(report).not.toContain('NaN');
  },
);

it('lists the assumed returns from cautious to aggressive, in whatever order they are stored', async () => {
  const report = await published('investment', {
    inputs: {
      clientRiskProfile: 'moderate',
      // From the client's policies, which these goals are not paid from.
      totalDiscretionaryMonthlyContributions: 900,
      goals: [{ currentContributionToGoal: 2500 }, { currentContributionToGoal: 500 }, {}],
      // The database keeps a stored object's fields in its own order.
      expectedRealReturns: {
        growth: 0.065,
        balanced: 0.05,
        moderate: 0.035,
        aggressive: 0.08,
        conservative: 0.02,
      },
    },
    results: {
      portfolioSummary: { overallPortfolioHealth: 'critical' },
      goalResults: [{ goalName: 'Studies', goalType: 'wealth-creation' }],
      recommendations: [],
    },
  });
  expect(report).toContain('conservative2.0%moderate3.5%balanced5.0%growth6.5%aggressive8.0%');
  expect(report).toContain('Wealth creation');
  expectValue('Monthly Contributions to Goals', 'R 3 000');
  // On a solid colour, where a badge's own violet words cannot be read.
  expect(screen.getByText('critical').className).toMatch(/bg-red-600.* text-white/);
});

it('separates senior rebates, medical credits and remaining TFSA room on a mixed income report', async () => {
  const report = await published('tax', {
    inputs: {
      age: 76,
      employmentIncome: 100000,
      variableIncome: 8000,
      businessIncome: 24000,
      rentalIncome: 36000,
      interestIncome: 50000,
      dividendIncome: 12000,
      foreignIncome: 27000,
      capitalGainsRealised: 50000,
      raContributions: 8500,
    },
    finalResults: {
      grossIncome: 257000,
      taxableIncome: 176500,
      effectiveTaxRate: 0.1,
      incomeTaxBeforeRebates: 31770,
      netIncomeTax: 9270,
      totalTaxLiability: 25700,
      allowableExpenses: 9000,
      actualRADeduction: 8500,
      taxableInterest: 15500,
      primaryRebate: 15000,
      secondaryRebate: 4500,
      tertiaryRebate: 1500,
      medicalTaxCredits: 1000,
      additionalMedicalTaxCredit: 500,
      cgtPayable: 14030,
      dividendTax: 2400,
      maxAllowedRADeduction: 18500,
      totalRetirementContributions: 8500,
      raGap: 10000,
      raTaxSavingPotential: 1800,
      interestTaxLeakage: 2790,
      tfsaRemainingThisYear: 0,
      tfsaRemainingLifetime: 50000,
      notes: ['No foreign credits assumed'],
    },
    recommendations: [
      { id: 'ra', title: 'Add to pension', status: 'accepted', impactValue: 1800 },
      { id: 'tfsa', title: 'Review next year', status: 'pending' },
      { id: 'int', title: 'Move the savings account', status: 'rejected', impactValue: 2790 },
    ],
    adviserNotes: 'Check annual limits',
  });
  expectValue('Less: Tertiary Rebate (age 75+)', '(R 1 500)');
  expectValue('Less: Medical Tax Credits (Section 6A)', '(R 1 000)');
  expectValue('Foreign Income', 'R 27 000');
  expect(report).toContain('R 0 of room left this year, R 50 000 lifetime capacity');
  expect(report).toContain('Impact: R 1 800');
  expect(report).toContain('Potential Savings: R 1 800');
  // The adviser was told that what they leave out is not in the client's report.
  expect(report).not.toContain('Move the savings account');
  expect(report).not.toMatch(/accepted|rejected|pending/i);
  expect(report).toContain('Check annual limits');
  expect(report).toContain('No foreign credits assumed');
});

it('shows the retirement age and savings the adviser used, not the profile figures stored beside them', async () => {
  await published('retirement', {
    inputs: {
      // Filled in by the server when the draft is created.
      intendedRetirementAge: 65,
      totalCurrentRetirementCapital: 130000,
      totalMonthlyContribution: 3100,
      // What the adviser entered.
      currentAge: 40,
      retirementAge: 60,
      currentRetirementSavings: 0,
      currentMonthlyContribution: 0,
    },
    results: {
      yearsToRetirement: 20,
      yearsInRetirement: 25,
      hasShortfall: false,
      requiredAdditionalContribution: 0,
      realGrowthRate: 0.1,
      realSalaryGrowth: 0.06,
    },
  });
  expectValue('Retirement Age', '60 years');
  expectValue('Years to Go', '20 years');
  expectValue('Current Savings', 'R 0');
  expectValue('Current Retirement Capital', 'R 0');
  expectValue('Current Monthly Contribution', 'R 0');
});

describe('the tax computation', () => {
  const taxInputs: TaxPlanningInputs = {
    age: 45,
    maritalStatus: 'single',
    taxResidency: 'resident',
    numberOfDependants: 0,
    employmentIncome: 600000,
    variableIncome: 0,
    businessIncome: 0,
    rentalIncome: 90000,
    rentalExpenses: 30000,
    interestIncome: 50000,
    dividendIncome: 20000,
    foreignIncome: 0,
    capitalGainsRealised: 200000,
    raContributions: 40000,
    tfsaContributionsLifetime: 0,
    medicalSchemeMembers: 1,
  };

  it('has lines that add up to the taxable income and the total', async () => {
    const finalResults = TaxPlanningCalculationService.calculate(taxInputs);
    await published('tax', { inputs: taxInputs, finalResults, recommendations: [] });

    // Every line from "Gross Income" down to the next rule, signed as it reads.
    const rows = [...document.querySelectorAll('.justify-between')].map((row) => {
      const [label, value] = [...row.children].map((cell) => cell.textContent ?? '');
      const amount = Number(value.replace(/[^0-9.]/g, ''));
      return { label, amount: value.startsWith('(') ? -amount : amount };
    });
    const from = (label: string) => rows.findIndex((row) => row.label === label);
    const sum = (start: string, end: string) =>
      rows.slice(from(start), from(end)).reduce((total, row) => total + row.amount, 0);

    expect(sum('Gross Income', 'Taxable Income')).toBeCloseTo(finalResults.taxableIncome, -1);
    expect(finalResults.cgtPayable).toBeGreaterThan(0);
    expect(sum('Net Income Tax', 'Total Tax Liability')).toBeCloseTo(
      finalResults.totalTaxLiability,
      -1,
    );
  });

  it('names no taxed gain when a loss is larger than the income and the gain is exempt', async () => {
    const inputs = {
      ...taxInputs,
      employmentIncome: 20000,
      rentalExpenses: 400000,
      capitalGainsRealised: 10000,
    };
    const finalResults = TaxPlanningCalculationService.calculate(inputs);
    expect(finalResults.taxableIncome).toBe(0);
    const report = await published('tax', { inputs, finalResults, recommendations: [] });
    expect(report).toContain('Less: Rental & Business Expenses');
    expect(report).not.toContain('Taxable Capital Gain');
  });
});
