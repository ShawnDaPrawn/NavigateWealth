/**
 * Saving for a child's school and university fees: what the fees will be at
 * education inflation, and the monthly saving that meets every one of them.
 */
import { figureValue, type CalculatorDefinition, type CalculatorTable } from '../types.ts';
import {
  durationText,
  escalationProblem,
  isNumber,
  monthlyEffectiveRate,
  netReturnProblem,
  percentText,
  rands,
  rate,
} from '../maths.ts';

export interface EducationFundingValues {
  [key: string]: number;
  childAge: number;
  schoolStartAge: number;
  schoolYears: number;
  schoolCostToday: number;
  universityStartAge: number;
  universityYears: number;
  universityCostToday: number;
  savedAlready: number;
  educationInflation: number;
  annualReturn: number;
  annualFees: number;
  contributionEscalation: number;
}

const SCHOOL = 'School';
const UNIVERSITY = 'University or college';

export interface EducationYear {
  age: number;
  fee: number;
  saved: number;
  /** Balance at the end of the year. */
  balance: number;
}

/** The fee due at the start of each year from now, in the money of that year. */
export function educationFees(v: EducationFundingValues): number[] {
  const childAge = Math.round(v.childAge);
  const lastAge = Math.max(
    v.schoolYears > 0 ? v.schoolStartAge + v.schoolYears - 1 : childAge - 1,
    v.universityYears > 0 ? v.universityStartAge + v.universityYears - 1 : childAge - 1,
  );
  const fees: number[] = [];
  for (let age = childAge; age <= lastAge; age++) {
    const atSchool = age >= v.schoolStartAge && age < v.schoolStartAge + v.schoolYears;
    const atUniversity =
      age >= v.universityStartAge && age < v.universityStartAge + v.universityYears;
    const today = (atSchool ? v.schoolCostToday : 0) + (atUniversity ? v.universityCostToday : 0);
    fees.push(today * Math.pow(1 + rate(v.educationInflation), age - childAge));
  }
  // Years that cost nothing at the end, such as a sponsored degree, are not saved for.
  while (fees.at(-1) === 0) fees.pop();
  return fees;
}

/**
 * Runs the fund: each year's fee is paid at the start of the year, then
 * twelve monthly savings are added, until the last fee is paid. A fee due now
 * that the savings cannot meet is `dueNow`: no saving plan can cover it, so
 * the fund starts from nothing after it.
 */
export function runEducationFund(
  v: EducationFundingValues,
  fees: number[],
  monthlySaving: number,
): { years: EducationYear[]; lowest: number; dueNow: number } {
  const monthly = monthlyEffectiveRate(rate(v.annualReturn - v.annualFees));
  const childAge = Math.round(v.childAge);
  const years: EducationYear[] = [];
  let balance = v.savedAlready;
  let lowest = 0;
  let dueNow = 0;
  let saving = monthlySaving;
  fees.forEach((fee, index) => {
    balance -= fee;
    if (index === 0 && balance < 0) {
      dueNow = -balance;
      balance = 0;
    }
    lowest = Math.min(lowest, balance);
    const last = index === fees.length - 1;
    let saved = 0;
    if (!last) {
      for (let month = 0; month < 12; month++) {
        balance = balance * (1 + monthly) + saving;
        saved += saving;
      }
      saving *= 1 + rate(v.contributionEscalation);
    }
    years.push({ age: childAge + index, fee, saved, balance });
  });
  return { years, lowest, dueNow };
}

/** The least first-year monthly saving that pays every fee as it falls due. */
export function educationSavingNeeded(v: EducationFundingValues, fees: number[]): number {
  if (fees.length === 0) return 0;
  const short = (saving: number) => runEducationFund(v, fees, saving).lowest < -0.005;
  if (!short(0)) return 0;
  let high = Math.max(1000, fees.reduce((sum, fee) => sum + fee, 0) / 12);
  let guard = 0;
  while (short(high) && guard++ < 60) high *= 2;
  let low = 0;
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (short(mid)) low = mid;
    else high = mid;
  }
  return high;
}

export const educationFundingCalculator: CalculatorDefinition<EducationFundingValues> = {
  id: 'education-funding',
  title: 'Education funding',
  area: 'investment',
  summary: 'Works out the saving needed for school and university fees at education inflation.',
  answers: "How much must I save for my child's education?",
  needs: [
    "The child's age",
    "School and university fees a year, in today's money",
    'When each starts and how long it lasts',
    'What is already saved',
  ],
  gives: [
    'The monthly saving that pays every fee',
    'What the fees come to, year by year',
    'The fund year by year',
  ],
  fields: [
    { key: 'childAge', label: "The child's age now", kind: 'number' },
    { key: 'schoolStartAge', label: 'Age when the fees start', kind: 'number', group: SCHOOL },
    {
      key: 'schoolYears',
      label: 'Years of fees',
      kind: 'number',
      unit: 'years',
      group: SCHOOL,
      help: '0 to leave school fees out.',
    },
    {
      key: 'schoolCostToday',
      label: "Fees a year, in today's money",
      kind: 'currency',
      group: SCHOOL,
      visible: (v) => v.schoolYears > 0,
    },
    {
      key: 'universityStartAge',
      label: 'Age when the fees start',
      kind: 'number',
      group: UNIVERSITY,
    },
    {
      key: 'universityYears',
      label: 'Years of fees',
      kind: 'number',
      unit: 'years',
      group: UNIVERSITY,
      help: '0 to leave it out.',
    },
    {
      key: 'universityCostToday',
      label: "Fees a year, in today's money",
      kind: 'currency',
      group: UNIVERSITY,
      visible: (v) => v.universityYears > 0,
      help: 'Tuition, accommodation, books and living costs.',
    },
    { key: 'savedAlready', label: 'Already saved for this', kind: 'currency' },
    {
      key: 'educationInflation',
      label: 'Yearly increase in fees',
      kind: 'percent',
      assumption: true,
    },
    { key: 'annualReturn', label: 'Return before fees', kind: 'percent', assumption: true },
    { key: 'annualFees', label: 'Total yearly fees', kind: 'percent', assumption: true },
    {
      key: 'contributionEscalation',
      label: 'Yearly increase in the saving',
      kind: 'percent',
      assumption: true,
    },
  ],
  handOffs: [
    {
      to: 'tfsa',
      label: 'See this saving in a tax-free savings account',
      carry: (v, result) => {
        const monthly = figureValue(result, 'Saving a month to start');
        return monthly && monthly > 0
          ? {
              monthlyContribution: Math.round(monthly),
              annualReturn: v.annualReturn,
              annualFees: v.annualFees,
            }
          : null;
      },
    },
  ],
  defaults: {
    childAge: 3,
    schoolStartAge: 6,
    schoolYears: 12,
    schoolCostToday: 60000,
    universityStartAge: 18,
    universityYears: 4,
    universityCostToday: 150000,
    savedAlready: 50000,
    educationInflation: 8,
    annualReturn: 10,
    annualFees: 1,
    contributionEscalation: 6,
  },
  problem(v) {
    if (!isNumber(v.childAge) || v.childAge < 0 || v.childAge > 30) {
      return "Enter the child's age, from 0 to 30.";
    }
    const counts = [v.schoolStartAge, v.schoolYears, v.universityStartAge, v.universityYears];
    if (counts.some((count) => !isNumber(count) || count < 0 || count > 40)) {
      return 'Enter ages and years between 0 and 40.';
    }
    const amounts = [v.schoolCostToday, v.universityCostToday, v.savedAlready];
    if (amounts.some((amount) => !isNumber(amount) || amount < 0)) {
      return 'Enter amounts of zero or more.';
    }
    const rates =
      escalationProblem(v.educationInflation, 'a yearly increase in fees') ??
      netReturnProblem(v.annualReturn, v.annualFees) ??
      escalationProblem(v.contributionEscalation, 'a yearly increase in the saving');
    if (rates) return rates;
    if (educationFees(v).every((fee) => fee <= 0)) {
      return 'Enter fees that are still to come: the years of fees, and what they cost.';
    }
    return null;
  },
  compute(v) {
    const fees = educationFees(v);
    const saving = educationSavingNeeded(v, fees);
    const run = runEducationFund(v, fees, saving);
    const total = fees.reduce((sum, fee) => sum + fee, 0);
    const { dueNow } = run;
    const leftOver = run.years.at(-1)?.balance ?? 0;
    const firstFeeIn = fees.findIndex((fee) => fee > 0);
    const yearsOfSaving = Math.max(0, fees.length - 1);
    const inflation = rate(v.educationInflation);
    const todayTotal = fees.reduce(
      (sum, fee, index) => sum + fee / Math.pow(1 + inflation, index),
      0,
    );

    const table: CalculatorTable = {
      title: 'Year by year',
      columns: [
        { label: "Child's age", format: 'number' },
        { label: 'Fees for the year', format: 'currency' },
        { label: 'Saved in the year', format: 'currency' },
        { label: 'Fund at the end of the year', format: 'currency' },
      ],
      rows: run.years.map((year) => [year.age, year.fee, year.saved, Math.max(0, year.balance)]),
    };

    const notes = [
      `Fees rise ${percentText(v.educationInflation)} a year, usually faster than prices in general. The fund earns ${percentText(v.annualReturn)} less ${percentText(v.annualFees)} in fees, and the saving rises ${percentText(v.contributionEscalation)} a year.`,
      "Each year's fees are paid at the start of the year. Saving runs until the year the last fees are paid.",
      `The saving shown is the least that pays every fee when it falls due. The fund ${leftOver >= 1 ? `has ${rands(leftOver)} left` : 'is empty'} after the last one. Where school fees start soon, most of them are met from that saving as it comes in.`,
    ];
    if (dueNow > 0) {
      notes.push(
        `${rands(dueNow)} of this year's fees is not covered by what is saved, and no monthly saving can cover a fee that is already due. The saving shown is for the fees after it.`,
      );
    }

    return {
      headline:
        saving > 0
          ? `Fees of ${rands(total)} fall due over the next ${durationText(fees.length * 12)}. Saving ${rands(saving)} a month${v.contributionEscalation > 0 ? ', rising each year,' : ''} pays every one of them${dueNow > 0 ? " after this year's" : ''}.`
          : dueNow > 0
            ? `Fees of ${rands(total)} fall due and ${rands(dueNow)} of this year's is not covered by what is saved. What is saved covers the rest.`
            : `What is already saved covers the fees of ${rands(total)}: no further saving is needed on these assumptions.`,
      figures: [
        {
          label: 'Saving a month to start',
          value: saving,
          format: 'currency',
          tone: saving > 0 || dueNow > 0 ? 'warn' : 'ok',
          meta:
            yearsOfSaving > 0
              ? `For ${yearsOfSaving} ${yearsOfSaving === 1 ? 'year' : 'years'}`
              : undefined,
        },
        { label: 'Fees in all, as they fall due', value: total, format: 'currency' },
        { label: "The same fees in today's money", value: todayTotal, format: 'currency' },
        {
          label: 'Years until the first fees',
          value: Math.max(0, firstFeeIn),
          format: 'years',
        },
        ...(dueNow > 0
          ? [
              {
                label: "Short on this year's fees",
                value: dueNow,
                format: 'currency' as const,
                tone: 'bad' as const,
              },
            ]
          : []),
        {
          label: 'Largest fee for one year',
          value: Math.max(...fees),
          format: 'currency',
        },
      ],
      tables: [table],
      notes,
    };
  },
};
