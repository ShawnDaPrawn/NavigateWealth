/**
 * The next step a public calculator offers once it has an answer: a short
 * line about what the answer means for the visitor, and the consultation or
 * quote that follows from it.
 *
 * It reads the answer only to choose its words (a retirement shortfall reads
 * differently from a plan on track). It carries no figure anywhere: the links
 * are plain paths, and what is reported to analytics is the calculator and
 * which link was followed (§23.4).
 *
 * Pure: no React.
 */
import { figureValue, type CalculatorResult } from '../../shared/calculators/types';

/** Which link was followed, as analytics records it. */
export type CalculatorNextStepKind = 'consultation' | 'quote';

export interface CalculatorNextStepLink {
  label: string;
  to: string;
  kind: CalculatorNextStepKind;
}

export interface CalculatorNextStep {
  title: string;
  text: string;
  primary: CalculatorNextStepLink;
  secondary?: CalculatorNextStepLink;
}

const CONSULTATION: CalculatorNextStepLink = {
  label: 'Schedule a Free Consultation',
  to: '/schedule-consultation',
  kind: 'consultation',
};

function quote(label: string, service: string): CalculatorNextStepLink {
  return { label, to: `/get-quote/${service}`, kind: 'quote' };
}

const STEPS: Record<string, (result: CalculatorResult) => CalculatorNextStep> = {
  retirement: (result) =>
    (figureValue(result, 'Shortfall') ?? 0) > 0
      ? {
          title: 'There is a gap to close',
          text: 'How much you put away, the tax relief on it, how it is invested and when you retire all move the answer. An adviser can work through them with you.',
          primary: CONSULTATION,
          secondary: quote('Get a Retirement Planning Quote', 'retirement-planning'),
        }
      : {
          title: 'On track, on these figures',
          text: 'Returns, fees and contributions change over the years. A regular review keeps the plan on course.',
          primary: CONSULTATION,
          secondary: quote('Get a Retirement Planning Quote', 'retirement-planning'),
        },
  'bond-repayment': () => ({
    title: 'Your bond is one part of the plan',
    text: 'Paying extra, investing instead, and keeping the bond covered if something happens to you: an adviser can weigh them up with you.',
    primary: CONSULTATION,
    secondary: quote('Get a Life Cover Quote', 'risk-management'),
  }),
  'income-tax': () => ({
    title: 'See what the tax rules allow you',
    text: 'Retirement contributions, tax-free savings and how your income is structured all change what you pay. An adviser can look at yours.',
    primary: quote('Get a Tax Planning Quote', 'tax-planning'),
    secondary: CONSULTATION,
  }),
  'two-pot': () => ({
    title: 'A withdrawal now is less at retirement',
    text: 'The tax, what the money would have grown to, and the other ways to raise the cash: an adviser can weigh them up with you before you withdraw.',
    primary: CONSULTATION,
    secondary: quote('Get a Retirement Planning Quote', 'retirement-planning'),
  }),
  'cost-of-delay': () => ({
    title: 'The years matter more than the amount',
    text: 'How much to put away, how it is invested and what it costs in fees all move the answer. An adviser can help you set it up.',
    primary: CONSULTATION,
    secondary: quote('Get an Investment Quote', 'investment-management'),
  }),
  'bond-affordability': () => ({
    title: 'Buying a home is one part of the plan',
    text: 'The deposit, the costs on the day and keeping the bond covered if something happens to you: an adviser can look at them with you.',
    primary: CONSULTATION,
    secondary: quote('Get a Life Cover Quote', 'risk-management'),
  }),
  'emergency-fund': () => ({
    title: 'A safety net comes first',
    text: 'Where to keep it, how much is enough for you and what comes after it: an adviser can work it into a plan with you.',
    primary: CONSULTATION,
  }),
  tfsa: () => ({
    title: 'Tax-free savings work best alongside the rest',
    text: 'How it fits with retirement savings and other investments, and how it is invested: an adviser can look at the whole picture with you.',
    primary: CONSULTATION,
    secondary: quote('Get an Investment Quote', 'investment-management'),
  }),
  'savings-goal': () => ({
    title: 'A goal is easier with a plan behind it',
    text: 'How it is invested, what it costs in fees and how it fits with your other goals all move the answer. An adviser can work through them with you.',
    primary: CONSULTATION,
    secondary: quote('Get an Investment Quote', 'investment-management'),
  }),
  'education-funding': () => ({
    title: 'Fees rise faster than most things',
    text: 'How the saving is invested, and what happens to it if something happens to you: an adviser can work through them with you.',
    primary: CONSULTATION,
    secondary: quote('Get an Investment Quote', 'investment-management'),
  }),
  'life-cover': (result) =>
    (figureValue(result, 'Cover shortfall') ?? 0) > 0
      ? {
          title: 'There is a gap in the cover',
          text: 'What kind of cover, for how long and from which insurer all change the cost. An adviser can compare them with you.',
          primary: quote('Get a Life Cover Quote', 'risk-management'),
          secondary: CONSULTATION,
        }
      : {
          title: 'Covered, on these figures',
          text: 'Debts, income and family change over the years. A regular review keeps the cover in step.',
          primary: CONSULTATION,
          secondary: quote('Get a Life Cover Quote', 'risk-management'),
        },
  'estate-duty': (result) =>
    (figureValue(result, 'Estate duty') ?? 0) > 0
      ? {
          title: 'There is duty to pay, on these figures',
          text: 'How the estate is left, the cash it has to pay the duty and costs, and the will behind it: an adviser can work through them with you.',
          primary: quote('Get an Estate Planning Quote', 'estate-planning'),
          secondary: CONSULTATION,
        }
      : {
          title: 'No duty, on these figures',
          text: 'The costs of winding up an estate still fall due, and estates change. A will and a regular review keep it in order.',
          primary: CONSULTATION,
          secondary: quote('Get an Estate Planning Quote', 'estate-planning'),
        },
};

/** The next step for this calculator's answer, or null when there is no answer yet. */
export function calculatorNextStep(
  calculatorId: string,
  result: CalculatorResult | null,
): CalculatorNextStep | null {
  if (!result) return null;
  const step = STEPS[calculatorId];
  return step
    ? step(result)
    : {
        title: 'Talk it through with an adviser',
        text: 'A calculator answers one question. A financial plan puts the answers together.',
        primary: CONSULTATION,
      };
}
