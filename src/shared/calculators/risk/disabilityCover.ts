/**
 * Disability and income protection need, on the Risk Planning FNA's engine:
 * the lump sum that replaces lost income to retirement, after the income
 * protection already in place, and the monthly income protection itself.
 */
import {
  DISABILITY_COVER,
  INCOME_PROTECTION,
  RISK_ASSUMPTION_DEFAULTS,
  calculateDisabilityCover,
  calculateIncomeProtection,
  normaliseRiskInput,
} from '../../fna-calculations/riskPlanning';
import type { CalculatorDefinition } from '../types';
import {
  durationText,
  escalationProblem,
  isNumber,
  percentProblem,
  percentText,
  rands,
} from '../maths';

export interface DisabilityCoverValues {
  [key: string]: number | string;
  netMonthlyIncome: number;
  currentAge: number;
  retirementAge: number;
  existingLumpSum: number;
  existingPermanentIncome: number;
  permanentEscalation: string;
  existingTemporaryIncome: number;
  investmentReturn: number;
  incomeEscalation: number;
  replacementRatio: number;
}

const IN_PLACE = 'Cover in place';

export const disabilityCoverCalculator: CalculatorDefinition<DisabilityCoverValues> = {
  id: 'disability-cover',
  title: 'Disability and income protection need',
  area: 'risk',
  summary: 'Works out the lump sum and monthly income needed if the client cannot work.',
  answers: 'What do I need if I can never work again?',
  needs: [
    'Take-home income, age and planned retirement age',
    'Disability and income protection cover in place',
  ],
  gives: [
    'Lump-sum disability need and shortfall',
    'Monthly income protection need and shortfall',
    'How the lump sum is built up',
  ],
  fields: [
    { key: 'netMonthlyIncome', label: 'Take-home income a month', kind: 'currency' },
    { key: 'currentAge', label: 'Age now', kind: 'number' },
    { key: 'retirementAge', label: 'Retirement age', kind: 'number' },
    {
      key: 'existingLumpSum',
      label: 'Lump-sum disability cover',
      kind: 'currency',
      group: IN_PLACE,
    },
    {
      key: 'existingPermanentIncome',
      label: 'Income protection to retirement, a month',
      kind: 'currency',
      group: IN_PLACE,
    },
    {
      key: 'permanentEscalation',
      label: 'How that benefit increases in payment',
      kind: 'select',
      group: IN_PLACE,
      visible: (v) => v.existingPermanentIncome > 0,
      options: [
        { value: 'cpi-linked', label: 'With inflation' },
        { value: 'level', label: 'It stays level' },
        { value: 'fixed-1', label: '1% a year' },
        { value: 'fixed-2', label: '2% a year' },
        { value: 'fixed-3', label: '3% a year' },
        { value: 'fixed-4', label: '4% a year' },
        { value: 'fixed-5', label: '5% a year' },
      ],
    },
    {
      key: 'existingTemporaryIncome',
      label: 'Temporary income protection, a month',
      kind: 'currency',
      group: IN_PLACE,
      help: 'Paid for up to two years while the client recovers.',
    },
    { key: 'investmentReturn', label: 'Return on the capital', kind: 'percent', assumption: true },
    {
      key: 'incomeEscalation',
      label: 'Yearly increase in income',
      kind: 'percent',
      assumption: true,
    },
    {
      key: 'replacementRatio',
      label: 'Share of income to replace',
      kind: 'percent',
      assumption: true,
    },
  ],
  defaults: {
    netMonthlyIncome: 45000,
    currentAge: 40,
    retirementAge: 65,
    existingLumpSum: 1000000,
    existingPermanentIncome: 20000,
    permanentEscalation: 'cpi-linked',
    existingTemporaryIncome: 20000,
    investmentReturn: RISK_ASSUMPTION_DEFAULTS.INVESTMENT_RETURN,
    incomeEscalation: RISK_ASSUMPTION_DEFAULTS.INCOME_ESCALATION,
    replacementRatio: RISK_ASSUMPTION_DEFAULTS.DISABILITY_INCOME_REPLACEMENT_RATIO,
  },
  problem(v) {
    if (!isNumber(v.netMonthlyIncome) || v.netMonthlyIncome <= 0) {
      return 'Enter the take-home income.';
    }
    if (!isNumber(v.currentAge) || v.currentAge < 16 || v.currentAge > 80) {
      return 'Enter an age between 16 and 80.';
    }
    if (!isNumber(v.retirementAge) || v.retirementAge <= v.currentAge || v.retirementAge > 85) {
      return 'Enter a retirement age after the current age, up to 85.';
    }
    const amounts = [v.existingLumpSum, v.existingPermanentIncome, v.existingTemporaryIncome];
    if (amounts.some((amount) => !isNumber(amount) || amount < 0)) {
      return 'Enter cover of zero or more.';
    }
    return (
      percentProblem(v.investmentReturn, 'a return', 0, 30) ??
      escalationProblem(v.incomeEscalation, 'a yearly increase in income') ??
      percentProblem(v.replacementRatio, 'a share of income', 0, 100)
    );
  },
  compute(v) {
    const input = normaliseRiskInput({
      netMonthlyIncome: v.netMonthlyIncome,
      grossMonthlyIncome: v.netMonthlyIncome,
      currentAge: Math.round(v.currentAge),
      retirementAge: Math.round(v.retirementAge),
      existingCover: {
        disability: { personal: v.existingLumpSum, group: 0 },
        incomeProtection: {
          temporary: { personal: v.existingTemporaryIncome, group: 0 },
          permanent: { personal: v.existingPermanentIncome, group: 0 },
        },
      },
      incomeProtectionSettings: { permanent: { escalation: v.permanentEscalation } },
      investmentReturnAssumption: v.investmentReturn,
      incomeEscalationAssumption: v.incomeEscalation,
      disabilityIncomeReplacementRatio: v.replacementRatio,
    });
    const lump = calculateDisabilityCover(input);
    const income = calculateIncomeProtection(input);
    const loss = lump.capitalisedIncomeLoss;
    const term = loss.termYears ?? 0;
    const costs = lump.additionalDisabilityCosts;
    const lumpSurplus = Math.max(0, lump.existingCover.total - lump.grossNeed);

    const notes = [
      'The same method as the Risk Planning analysis: the present value of the income lost to retirement age, less the value of income protection already in place, plus once-off costs.',
      `Once-off costs allowed for: ${rands(DISABILITY_COVER.VEHICLE_ADAPTATION)} to adapt a vehicle, ${rands(DISABILITY_COVER.MEDICAL_EQUIPMENT)} for medical equipment and ${rands(DISABILITY_COVER.ONCE_OFF_CARE_COSTS)} for care.`,
      `The capital is assumed to earn ${percentText(v.investmentReturn)} a year, with the income rising ${percentText(v.incomeEscalation)} a year, over the ${durationText(term * 12)} to age ${Math.round(v.retirementAge)}.`,
      'Income protection is worked on all of take-home income. Temporary and permanent benefits cover different periods, so one is not set off against the other.',
      'This assumes total and permanent disability as an insurer defines it.',
    ];
    if (income.permanent.exceedsLimit) {
      notes.push(
        `The income need is above ${rands(INCOME_PROTECTION.DEFAULT_INSURABLE_MAXIMUM_MONTHLY)} a month, more than insurers usually cover, so underwriting may limit it.`,
      );
    }

    return {
      headline:
        lump.netShortfall > 0
          ? `The lump sum needed is ${rands(lump.grossNeed)} against ${rands(lump.existingCover.total)} in place, a shortfall of ${rands(lump.netShortfall)}. Income protection is ${rands(income.permanent.netShortfall)} a month short.`
          : `The lump sum needed is ${rands(lump.grossNeed)} and ${rands(lump.existingCover.total)} is in place. Income protection is ${rands(income.permanent.netShortfall)} a month short.`,
      figures: [
        // One label whatever the answer, so saved scenarios line up.
        {
          label: 'Lump-sum shortfall',
          value: Math.max(0, lump.netShortfall),
          format: 'currency',
          tone: lump.netShortfall > 0 ? 'bad' : 'ok',
          meta:
            lump.netShortfall > 0 ? undefined : `${rands(lumpSurplus)} more cover than the need`,
        },
        { label: 'Lump sum needed', value: lump.grossNeed, format: 'currency' },
        {
          label: 'Income protection shortfall, a month',
          value: income.permanent.netShortfall,
          format: 'currency',
          tone: income.permanent.netShortfall > 0 ? 'bad' : 'ok',
          meta: 'To retirement age',
        },
        {
          label: 'Temporary income shortfall, a month',
          value: income.temporary.netShortfall,
          format: 'currency',
          tone: income.temporary.netShortfall > 0 ? 'warn' : 'ok',
        },
        {
          label: 'Income protection needed, a month',
          value: income.permanent.calculatedNeed,
          format: 'currency',
        },
      ],
      tables: [
        {
          title: 'How the lump sum is built up',
          columns: [{ label: 'Item' }, { label: 'Amount', format: 'currency' }],
          rows: [
            [
              `Income lost over ${durationText(term * 12)}, in today's money`,
              loss.grossCapitalisedLoss ?? 0,
            ],
            ['Less: value of income protection in place', -(loss.permanentIPOffset ?? 0)],
            ['Vehicle adaptation', costs.vehicleAdaptation],
            ['Medical equipment', costs.medicalEquipment],
            ['Care', costs.onceOffCareCosts],
            ['Lump sum needed', lump.grossNeed],
            ['Less: lump-sum cover in place', -lump.existingCover.total],
            lump.netShortfall > 0
              ? ['Shortfall', lump.netShortfall]
              : ['Cover above the need', lumpSurplus],
          ],
        },
        {
          title: 'Monthly income protection',
          columns: [
            { label: 'Benefit' },
            { label: 'Needed', format: 'currency' },
            { label: 'In place', format: 'currency' },
            { label: 'Shortfall', format: 'currency' },
          ],
          rows: [
            [
              'While recovering',
              income.temporary.calculatedNeed,
              income.temporary.existingCover.total,
              income.temporary.netShortfall,
            ],
            [
              'To retirement age',
              income.permanent.calculatedNeed,
              income.permanent.existingCover.total,
              income.permanent.netShortfall,
            ],
          ],
        },
      ],
      notes,
    };
  },
};
