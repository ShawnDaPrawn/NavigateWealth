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
