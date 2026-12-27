/**
 * The retirement planner. It runs the Retirement FNA's engine
 * (`fna-calculations/retirement.ts`), so a quick model here and a published
 * FNA give the same capital for the same inputs, and adds the year-by-year
 * path to and through retirement.
 */
import {
  RETIREMENT_DEFAULT_ASSUMPTIONS as D,
  RETIREMENT_DRAWDOWN,
  roundedDrawdownLimit,
  calculateRetirement,
} from '../../fna-calculations/retirement.ts';
import { figureValue, type CalculatorDefinition, type CalculatorTable } from '../types.ts';
import {
  durationText,
  escalationProblem,
  inflationProblem,
  isAnnuityAge,
  isNumber,
  monthlyEffectiveRate,
  netReturnProblem,
  percentText,
  presentValue,
  rands,
  rate,
} from '../maths.ts';

export interface RetirementPlannerValues {
  [key: string]: number;
  currentAge: number;
  retirementAge: number;
  grossMonthlyIncome: number;
  currentRetirementSavings: number;
  otherRetirementCapital: number;
  monthlyContribution: number;
  otherMonthlyRetirementIncome: number;
  replacementRatio: number;
  yearsInRetirement: number;
  preRetirementReturn: number;
  postRetirementReturn: number;
  annualFees: number;
  inflation: number;
  salaryEscalation: number;
}

function number(value: unknown): number | undefined {
  const n = Number(value);
  return value !== null && value !== '' && Number.isFinite(n) ? n : undefined;
}

export const retirementPlannerCalculator: CalculatorDefinition<RetirementPlannerValues> = {
  id: 'retirement',
  title: 'Retirement planner',
  area: 'retirement',
  summary:
    'Projects retirement capital, compares it with the capital the target income needs, and shows the shortfall and what closes it.',
  answers: 'Am I on track to retire on the income I need?',
  needs: [
    'Current age and retirement age',
    'Gross monthly income',
    'Retirement savings and monthly contributions',
    'Returns, inflation and salary increases',
  ],
  gives: [
    'Capital at retirement against the capital needed',
    'Shortfall and the extra monthly contribution that closes it',
    'The income the projected capital can sustain, and how long it lasts',
    'Year-by-year projection',
  ],
  fields: [
    { key: 'currentAge', label: 'Current age', kind: 'number' },
    { key: 'retirementAge', label: 'Retirement age', kind: 'number' },
    {
      key: 'grossMonthlyIncome',
      label: 'Gross monthly income',
      kind: 'currency',
      help: 'Before tax. The target retirement income is a share of this.',
    },
    { key: 'currentRetirementSavings', label: 'Retirement savings now', kind: 'currency' },
    {
      key: 'otherRetirementCapital',
      label: 'Other capital set aside for retirement',
      kind: 'currency',
    },
    {
      key: 'monthlyContribution',
      label: 'Monthly contributions',
      kind: 'currency',
      help: 'Employee and employer together.',
    },
    {
      key: 'otherMonthlyRetirementIncome',
      label: 'Other monthly income in retirement',
      kind: 'currency',
      help: "In today's money: rental income, a guaranteed pension.",
    },
    {
      key: 'replacementRatio',
      label: 'Income needed in retirement',
      kind: 'percent',
      assumption: true,
      help: 'As a share of gross income.',
    },
    {
      key: 'yearsInRetirement',
      label: 'Years in retirement',
      kind: 'number',
      unit: 'years',
      assumption: true,
    },
    {
      key: 'preRetirementReturn',
      label: 'Return before retirement',
      kind: 'percent',
      assumption: true,
    },
    {
      key: 'postRetirementReturn',
      label: 'Return in retirement',
      kind: 'percent',
      assumption: true,
    },
    {
      key: 'annualFees',
      label: 'Total yearly fees',
      kind: 'percent',
      assumption: true,
      help: 'Leave at 0 when the returns above are already after fees.',
    },
    { key: 'inflation', label: 'Inflation', kind: 'percent', assumption: true },
    {
      key: 'salaryEscalation',
      label: 'Yearly salary increase',
      kind: 'percent',
      assumption: true,
      help: 'Contributions increase with salary.',
    },
  ],
  handOffs: [
    {
      to: 'cost-of-delay',
      label: 'See what putting off this saving would cost',
      carry: (v) => {
        const years = Math.round(v.retirementAge) - Math.round(v.currentAge);
        return v.monthlyContribution > 0 && years >= 2 && years <= 60
          ? {
              monthlyContribution: v.monthlyContribution,
              years,
              annualReturn: v.preRetirementReturn,
              annualFees: v.annualFees,
              contributionEscalation: v.salaryEscalation,
              inflation: v.inflation,
            }
          : null;
      },
    },
    {
      to: 'living-annuity',
      label: "Draw an income from the capital at retirement, in today's money",
      carry: (v, result) => {
        if (!isAnnuityAge(v.retirementAge)) return null;
        const atRetirement = figureValue(result, 'Capital at retirement');
        // The living annuity reads its figures as today's money, so the
        // capital goes over at today's value, not in retirement-date rands.
        const years = Math.max(0, Math.round(v.retirementAge) - Math.round(v.currentAge));
        const capital =
          atRetirement && atRetirement > 0
            ? presentValue(atRetirement, rate(v.inflation), years)
            : 0;
        return capital > 0
          ? {
              capital,
              age: v.retirementAge,
              annualReturn: v.postRetirementReturn,
              annualFees: v.annualFees,
              inflation: v.inflation,
            }
          : null;
      },
    },
  ],
  defaults: {
    currentAge: 40,
    retirementAge: D.retirementAge,
    grossMonthlyIncome: 50000,
    currentRetirementSavings: 500000,
    otherRetirementCapital: 0,
    monthlyContribution: 7500,
    otherMonthlyRetirementIncome: 0,
    replacementRatio: D.replacementRatio * 100,
    yearsInRetirement: D.yearsInRetirement,
    preRetirementReturn: D.preRetirementReturn * 100,
    postRetirementReturn: D.postRetirementReturn * 100,
    annualFees: 0,
    inflation: D.inflationRate * 100,
    salaryEscalation: D.salaryEscalation * 100,
  },
  problem(v) {
    if (!isNumber(v.currentAge) || v.currentAge < 16 || v.currentAge > 100) {
      return 'Enter a current age between 16 and 100.';
    }
    if (!isNumber(v.retirementAge) || v.retirementAge <= v.currentAge) {
      return 'The retirement age must be later than the current age.';
    }
    if (v.retirementAge > 100) return 'Enter a retirement age of 100 or younger.';
    if (!isNumber(v.grossMonthlyIncome) || v.grossMonthlyIncome <= 0) {
      return 'Enter the gross monthly income. The target retirement income is worked out from it.';
    }
    if (!isNumber(v.yearsInRetirement) || v.yearsInRetirement < 1 || v.yearsInRetirement > 60) {
      return 'Enter between 1 and 60 years in retirement.';
    }
    if (!isNumber(v.replacementRatio) || v.replacementRatio <= 0 || v.replacementRatio > 200) {
      return 'Enter the income needed in retirement as a percentage of gross income.';
    }
    return (
      netReturnProblem(v.preRetirementReturn, v.annualFees) ??
      netReturnProblem(v.postRetirementReturn, v.annualFees) ??
      inflationProblem(v.inflation) ??
      escalationProblem(v.salaryEscalation, 'a yearly salary increase')
    );
  },
  compute(v) {
    const fees = rate(v.annualFees || 0);
    const preReturn = rate(v.preRetirementReturn) - fees;
    const postReturn = rate(v.postRetirementReturn) - fees;
    const inflation = rate(v.inflation);
    const escalation = rate(v.salaryEscalation);
    const yearsIn = Math.round(v.yearsInRetirement);
    const currentAge = Math.round(v.currentAge);
    const retirementAge = Math.round(v.retirementAge);

    const r = calculateRetirement(
      {
        currentAge,
        retirementAge,
        currentGrossMonthlyIncome: v.grossMonthlyIncome,
        currentMonthlyContribution: v.monthlyContribution,
        currentRetirementSavings: v.currentRetirementSavings,
        otherRetirementCapital: v.otherRetirementCapital,
        otherMonthlyRetirementIncome: v.otherMonthlyRetirementIncome,
      },
      {
        retirementAge,
        yearsInRetirement: yearsIn,
        replacementRatio: rate(v.replacementRatio),
        inflationRate: inflation,
        preRetirementReturn: preReturn,
        postRetirementReturn: postReturn,
        salaryEscalation: escalation,
      },
      'first-year-end',
    );

    const yearsTo = r.yearsToRetirement;
    const deflator = Math.pow(1 + inflation, yearsTo);
    const annualFromCapital = (r.monthlyIncomeFromCapital ?? 0) * 12;

    const table: CalculatorTable = {
      title: 'Year by year',
      columns: [
        { label: 'Age', format: 'number' },
        { label: 'Paid in', format: 'currency' },
        { label: 'Income drawn', format: 'currency' },
        { label: 'Growth', format: 'currency' },
        { label: 'Capital at year end', format: 'currency' },
        { label: "In today's money", format: 'currency' },
      ],
      rows: [],
    };

    // To retirement: the engine's own month-by-month path, so the last row is
    // exactly its projected capital.
    const monthlyGrowth = monthlyEffectiveRate(preReturn);
    const monthlyEscalation = monthlyEffectiveRate(escalation);
    let capital = Math.max(0, v.currentRetirementSavings) + Math.max(0, v.otherRetirementCapital);
    let payment = Math.max(0, v.monthlyContribution);
    for (let year = 1; year <= yearsTo; year++) {
      const opening = capital;
      let paidIn = 0;
      for (let month = 0; month < 12; month++) {
        capital = capital * (1 + monthlyGrowth) + payment;
        paidIn += payment;
        payment *= 1 + monthlyEscalation;
      }
      table.rows.push([
        currentAge + year,
        paidIn,
        0,
        capital - opening - paidIn,
        capital,
        capital / Math.pow(1 + inflation, year),
      ]);
    }

    // In retirement: the income the plan needs from capital, rising with
    // inflation and drawn at each year end, until the horizon or the money runs out.
    let lastsYears = yearsIn;
    let depleted = false;
    for (let year = 1; year <= yearsIn; year++) {
      const need = annualFromCapital * Math.pow(1 + inflation, year);
      const growth = capital * postReturn;
      const drawn = Math.min(need, capital + growth);
      capital = capital + growth - drawn;
      if (capital < 0.5) capital = 0;
      table.rows.push([
        retirementAge + year,
        0,
        drawn,
        growth,
        capital,
        capital / Math.pow(1 + inflation, yearsTo + year),
      ]);
      if (drawn < need - 0.5) {
        lastsYears = year - 1;
        depleted = true;
        break;
      }
    }

    // What the projected capital itself can pay: the same annuity the engine
    // uses for the capital needed, run the other way.
    const realPost = (1 + postReturn) / (1 + inflation) - 1;
    const factor =
      Math.abs(realPost) < 0.000001 ? yearsIn : (1 - Math.pow(1 + realPost, -yearsIn)) / realPost;
    const sustainableMonthlyToday = r.projectedCapital / factor / 12 / deflator;
    const otherMonthlyToday = Math.max(0, v.otherMonthlyRetirementIncome);

    const shortfall = r.capitalShortfall;
    // Within a rand of the capital needed is on track, not a shortfall.
    const short = shortfall > 1;
    const lastsToAge = retirementAge + lastsYears;
    const drawdown = r.initialDrawdownRate ?? null;
    const crossedLimit = drawdown === null ? undefined : roundedDrawdownLimit(drawdown);

    const headline = short
      ? `Projected capital of ${rands(r.projectedCapital)} at ${retirementAge} is ${rands(shortfall)} short of the ${rands(r.requiredCapital)} the target income needs. An extra ${rands(r.requiredAdditionalContribution)} a month from now closes the gap.`
      : `On track: projected capital of ${rands(r.projectedCapital)} at ${retirementAge} covers the ${rands(r.requiredCapital)} the target income needs, with ${rands(-shortfall)} to spare.`;

    return {
      headline,
      figures: [
        {
          label: 'Capital at retirement',
          value: r.projectedCapital,
          format: 'currency',
          meta: `At ${retirementAge}. ${rands(r.projectedCapitalToday ?? 0)} in today's money`,
        },
        {
          label: 'Capital needed',
          value: r.requiredCapital,
          format: 'currency',
          meta: `${rands(r.requiredCapitalToday ?? 0)} in today's money`,
        },
        short
          ? {
              label: 'Shortfall',
              value: shortfall,
              format: 'currency',
              tone: 'bad',
              meta: `${Math.round(r.shortfallPercentage)}% of the capital needed`,
            }
          : {
              label: 'Shortfall',
              value: 0,
              format: 'currency',
              tone: 'ok',
              meta: `${rands(-shortfall)} more than needed`,
            },
        {
          label: 'Extra monthly contribution',
          value: short ? r.requiredAdditionalContribution : 0,
          format: 'currency',
          meta: `${rands(r.totalRecommendedContribution)} a month in total`,
          tone: short ? 'warn' : 'ok',
        },
        {
          label: 'Target monthly income',
          value: r.targetMonthlyIncomeToday ?? 0,
          format: 'currency',
          meta: "In today's money, before tax",
        },
        {
          label: 'Income the capital sustains',
          value: sustainableMonthlyToday,
          format: 'currency',
          meta: `A month in today's money, for ${durationText(yearsIn * 12)}`,
        },
        ...(otherMonthlyToday > 0
          ? [
              {
                label: 'Other monthly income in retirement',
                value: otherMonthlyToday,
                format: 'currency' as const,
                meta: `Including income from capital, ${rands(sustainableMonthlyToday + otherMonthlyToday)} a month in total in today's money`,
              },
            ]
          : []),
        drawdown === null
          ? {
              label: 'Unfunded monthly income',
              value: annualFromCapital / 12 / deflator,
              format: 'currency',
              meta: "In today's money. First-year drawdown unavailable because no capital is projected.",
              tone: 'bad',
            }
          : {
              label: 'First-year drawdown',
              value: drawdown * 100,
              format: 'percent',
              meta: crossedLimit
                ? `Just above ${percentText(crossedLimit * 100)} before rounding. High risk of running out.`
                : `Above ${percentText(RETIREMENT_DRAWDOWN.SUSTAINABLE_MAX * 100)} is at high risk of running out`,
              tone:
                r.drawdownStatus === 'sustainable' || r.drawdownStatus === 'not-required'
                  ? 'ok'
                  : r.drawdownStatus === 'high'
                    ? 'warn'
                    : 'bad',
            },
        {
          label: 'Capital lasts to age',
          value: lastsToAge,
          format: 'number',
          meta: depleted ? 'At the target income' : 'The full period planned for',
          tone: depleted ? 'bad' : 'ok',
        },
      ],
      tables: [table],
      notes: [
        ...(r.assumptionNotes ?? []),
        ...(fees > 0
          ? [
              `Fees of ${percentText(v.annualFees)} a year are taken off both returns before they are used.`,
            ]
          : ['Returns are taken as after fees.']),
        'Contributions are paid at the end of each month and adjusted monthly for salary growth. Retirement income is drawn at the end of each year and rises with inflation.',
        'Returns are not guaranteed. Tax on the retirement income and on any lump sum is not deducted.',
      ],
    };
  },
  /** Scenarios saved by the planner's first version used other field names. */
  restore(stored) {
    const out: Partial<RetirementPlannerValues> = {};
    const savings = number(stored.currentSavings);
    if (savings !== undefined) out.currentRetirementSavings = savings;
    const contribution = number(stored.contributionAmount);
    if (contribution !== undefined) {
      out.monthlyContribution =
        stored.contributionFrequency === 'annually' ? contribution / 12 : contribution;
    }
    const nominal = number(stored.nominalReturn);
    if (nominal !== undefined) out.preRetirementReturn = nominal;
    const fee = number(stored.annualFee);
    if (fee !== undefined) out.annualFees = fee;
    const growth = number(stored.contributionGrowthRate);
    if (growth !== undefined) out.salaryEscalation = growth;
    const lifeExpectancy = number(stored.lifeExpectancyAge);
    const retirementAge = number(stored.retirementAge);
    if (
      lifeExpectancy !== undefined &&
      retirementAge !== undefined &&
      lifeExpectancy > retirementAge
    ) {
      out.yearsInRetirement = lifeExpectancy - retirementAge;
    }
    return out;
  },
  prefill: {
    source: 'retirement',
    map(data) {
      const out: Partial<RetirementPlannerValues> = {};
      const set = (key: keyof RetirementPlannerValues & string, value: unknown) => {
        const n = number(value);
        if (n !== undefined && n > 0) out[key] = n;
      };
      set('currentAge', data.ageFromDateOfBirth ?? data.currentAge);
      set('retirementAge', data.intendedRetirementAge);
      set('grossMonthlyIncome', data.grossMonthlyIncome);
      set('monthlyContribution', data.totalMonthlyContribution);
      set('currentRetirementSavings', data.totalCurrentRetirementCapital);
      return out;
    },
  },
};
