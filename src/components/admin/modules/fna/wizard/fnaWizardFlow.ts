/**
 * The FNA wizard flow — one definition for every FNA / INA wizard.
 *
 * Every analysis (Risk, Medical, Retirement, Tax, Investment INA, Estate) runs
 * the same four steps in the same order:
 *
 *   1. Client details   — client data, prefilled from the client keys
 *   2. Calculation      — formula-driven, no edits
 *   3. Adjustments      — optional overrides, each with a recorded reason
 *   4. Review & publish
 *
 * The titles are plain words on purpose: advisers read "System
 * auto-calculation" and "Adviser manual adjustment" as two things they had to
 * do. The split they record (the system's figure, then the adviser's
 * override with a reason) is unchanged.
 *
 * Steps may not be skipped, and all prior data flows forward. The step titles,
 * their order and the navigation labels live here so they cannot drift apart
 * between wizards again; a wizard may only supply its own one-line step
 * descriptions.
 */

import type { FNAConfig } from '../types';

export type FNAWizardStepNumber = 1 | 2 | 3 | 4;

export type FNAWizardStepId = 'information' | 'calculation' | 'adjustment' | 'finalise';

export interface FNAWizardFlowStep {
  step: FNAWizardStepNumber;
  id: FNAWizardStepId;
  title: string;
  /** Used in "Back to …" labels. */
  shortTitle: string;
  description: string;
}

export const FNA_WIZARD_FLOW: readonly FNAWizardFlowStep[] = [
  {
    step: 1,
    id: 'information',
    title: 'Client details',
    shortTitle: 'Details',
    description: "Confirm the client's figures",
  },
  {
    step: 2,
    id: 'calculation',
    title: 'Calculation',
    shortTitle: 'Calculation',
    description: "Check the system's figures",
  },
  {
    step: 3,
    id: 'adjustment',
    title: 'Adjustments',
    shortTitle: 'Adjustments',
    description: 'Optional: change a figure, with a reason',
  },
  {
    step: 4,
    id: 'finalise',
    title: 'Review & publish',
    shortTitle: 'Review',
    description: 'Check the result and publish it',
  },
] as const;

export const FNA_WIZARD_STEP_COUNT = FNA_WIZARD_FLOW.length;

/** Primary footer action of each step. Identical in every wizard. */
export const FNA_WIZARD_NEXT_LABELS: Record<FNAWizardStepNumber, string> = {
  1: 'Run calculation',
  2: 'Next: Adjustments',
  3: 'Next: Review & publish',
  4: 'Publish FNA',
};

/** Dialog title of each wizard, keyed by the FNA registry type. */
export const FNA_WIZARD_TITLES = {
  risk: 'Risk Planning FNA',
  medical: 'Medical Aid FNA',
  retirement: 'Retirement Planning FNA',
  tax: 'Tax Planning FNA',
  investment: 'Investment Goals',
  estate: 'Estate Planning FNA',
} as const satisfies Record<FNAConfig['type'], string>;

export type FNAWizardType = keyof typeof FNA_WIZARD_TITLES;

export type FNAStepDescriptions = Partial<Record<FNAWizardStepNumber, string>>;

/**
 * The flow with a wizard's own step descriptions. Titles and order are fixed.
 */
export function buildFNAWizardSteps(descriptions: FNAStepDescriptions = {}): FNAWizardFlowStep[] {
  return FNA_WIZARD_FLOW.map((step) => ({
    ...step,
    description: descriptions[step.step] ?? step.description,
  }));
}

export function getFNAWizardStep(step: FNAWizardStepNumber): FNAWizardFlowStep {
  return FNA_WIZARD_FLOW[step - 1];
}

export function backLabelFor(step: FNAWizardStepNumber): string | null {
  if (step === 1) return null;
  return 'Back';
}

/**
 * Where a wizard opens.
 *
 * A wizard can only open past Step 1 when it has something to calculate from:
 * an accepted client intake. It then opens on Step 2 with the calculation
 * already run. Steps 3 and 4 depend on work done in the wizard itself, so a
 * request to open there is treated as a request for Step 2. Without intake
 * data every wizard opens on Step 1.
 */
export function resolveInitialFNAStep(
  startAtStep: number | undefined,
  intakePrefill: Record<string, unknown> | undefined,
): FNAWizardStepNumber {
  const hasIntake = !!intakePrefill && Object.keys(intakePrefill).length > 0;
  return hasIntake && typeof startAtStep === 'number' && startAtStep >= 2 ? 2 : 1;
}
