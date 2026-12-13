/**
 * The list of the questionnaire's steps: where the person is, what is
 * answered, and what still has a question open. It is the rail beside the
 * step on a desktop and the "All steps" sheet on a phone.
 */
import { AlertCircle, Check } from 'lucide-react';

import type { QuestionnaireReading, StepId } from '../../../shared/wills/questionnaire/reading';
import { cn } from '../../ui/utils';
import { STEP_LABELS } from './labels';
import { stepState, type StepState } from './stepState';

const STATE_WORDS: Record<StepState, string> = {
  current: 'You are here',
  answered: 'Answered',
  blocked: 'Something to fix',
  open: 'Not finished',
};

interface WillStepListProps {
  steps: readonly StepId[];
  reading: QuestionnaireReading;
  current: StepId;
  onGo: (step: StepId) => void;
}

export function WillStepList({ steps, reading, current, onGo }: WillStepListProps) {
  return (
    <nav aria-label="Steps of your will">
      <ol className="space-y-1">
        {steps.map((step, index) => {
          const state = stepState(reading, step, current);
          return (
            <li key={step}>
              <button
                type="button"
                onClick={() => onGo(step)}
                aria-current={state === 'current' ? 'step' : undefined}
                className={cn(
                  'flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500',
                  state === 'current'
                    ? 'bg-purple-50 font-semibold text-purple-900'
                    : 'text-gray-700 hover:bg-gray-100',
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold',
                    state === 'current' && 'border-purple-600 bg-purple-600 text-white',
                    state === 'answered' && 'border-emerald-600 bg-emerald-600 text-white',
                    state === 'blocked' && 'border-red-600 bg-red-50 text-red-700',
                    state === 'open' && 'border-gray-300 bg-white text-gray-600',
                  )}
                >
                  {state === 'answered' ? (
                    <Check className="size-4" strokeWidth={3} />
                  ) : state === 'blocked' ? (
                    <AlertCircle className="size-4" />
                  ) : (
                    index + 1
                  )}
                </span>
                <span className="min-w-0 flex-1">{STEP_LABELS[step].short}</span>
                <span className="sr-only">{STATE_WORDS[state]}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
