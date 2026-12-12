import {
  gapsOn,
  type QuestionnaireReading,
  type StepId,
} from '../../../shared/wills/questionnaire/reading';

export type StepState = 'current' | 'answered' | 'blocked' | 'open';

/** How one step stands: every question answered, a problem to fix, or still open. */
export function stepState(reading: QuestionnaireReading, step: StepId, current: StepId): StepState {
  if (step === current) return 'current';
  if (step === 'review') return 'open';
  if (gapsOn(reading, step).length > 0) return 'open';
  const blocked = reading.issues.some(
    (issue) => issue.section === step && issue.severity === 'blocker',
  );
  return blocked ? 'blocked' : 'answered';
}
