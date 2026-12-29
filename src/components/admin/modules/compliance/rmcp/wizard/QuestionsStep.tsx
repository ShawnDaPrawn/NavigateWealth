/** Step 1: the RMCP's risk questions, one card per risk factor. */
import { cn } from '../../../../../ui/utils';
import { DsCard, DsMeta, DsPill } from '../../../../layout/page';
import {
  ANSWER_SOURCE_LABELS,
  scoreAnswers,
  type RmcpQuestion,
} from '../../../../../../shared/compliance';
import type { PrefillOrigin } from '../reportHelpers';
import type { StepProps } from './shared';

export function QuestionsStep({
  report,
  framework,
  readOnly,
  origin,
  onAnswer,
  declared,
}: StepProps & {
  /** Where the pre-filled answers of this draft came from. */
  origin: PrefillOrigin;
  onAnswer: (questionId: string, index: number) => void;
  /** What the client declared about themselves, to check the answers against. */
  declared?: string[];
}) {
  const score = scoreAnswers(framework, report.answers);
  const prefilled = new Set(report.prefilled);

  return (
    <>
      <p className="text-sm text-nw-text-2" aria-live="polite">
        <span className="font-semibold text-nw-ink">
          {score.answered} of {score.questions} answered.
        </span>{' '}
        Choose the answer that fits best. Each answer carries the points your RMCP gives it.
      </p>

      {declared && declared.length > 0 && (
        <DsCard aria-label="What the client declared">
          <div className="grid gap-1.5 px-5 py-4 text-sm">
            <h2 className="text-[15px] font-semibold text-nw-ink">What the client declared</h2>
            <p className="text-[13px] text-nw-text-3">
              From the client’s own profile. Check your answers against it, and ask the client about
              anything that differs from what you know.
            </p>
            <ul className="mt-1 grid gap-1 text-nw-text">
              {declared.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        </DsCard>
      )}

      {framework.factors.map((factor) => {
        const factorScore = score.factors.find((f) => f.id === factor.id);
        return (
          <DsCard key={factor.id} aria-labelledby={'factor-' + factor.id}>
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 border-b border-nw-line-soft px-5 py-4">
              <div className="min-w-0">
                <h2 id={'factor-' + factor.id} className="text-[15px] font-semibold text-nw-ink">
                  {factor.name}
                </h2>
                <p className="text-[13px] text-nw-text-3">{factor.description}</p>
              </div>
              <DsMeta className="shrink-0">
                Counts {factor.weight}% of the score · {(factorScore?.score ?? 0).toFixed(1)} of{' '}
                {factor.weight} so far
              </DsMeta>
            </div>
            <div className="divide-y divide-nw-line-soft">
              {factor.questions.map((question) => (
                <Question
                  key={question.id}
                  question={question}
                  chosen={report.answers[question.id]}
                  disabled={readOnly}
                  prefillNote={
                    !prefilled.has(question.id)
                      ? null
                      : origin === 'last-report'
                        ? 'Carried over from the last report. Check that it is still true.'
                        : question.source === 'entity-pep'
                          ? 'From the record: a person behind this entity is marked as politically exposed. Check that it is still true.'
                          : `From the profile (${ANSWER_SOURCE_LABELS[question.source ?? '']}). Check that it is still true.`
                  }
                  onAnswer={(index) => onAnswer(question.id, index)}
                />
              ))}
            </div>
          </DsCard>
        );
      })}
    </>
  );
}

function Question({
  question,
  chosen,
  disabled,
  prefillNote,
  onAnswer,
}: {
  question: RmcpQuestion;
  chosen: number | undefined;
  disabled: boolean;
  prefillNote: string | null;
  onAnswer: (index: number) => void;
}) {
  const picked = question.answers[chosen ?? -1];
  return (
    <fieldset className="grid gap-2.5 px-5 py-4" disabled={disabled}>
      <legend className="float-left mb-1 w-full text-sm font-semibold text-nw-ink">
        {question.text}
      </legend>
      {prefillNote && (
        <p className="flex flex-wrap items-center gap-2 text-[13px] text-nw-text-3">
          <DsPill tone="info">Filled in for you</DsPill>
          {prefillNote}
        </p>
      )}
      <div className="grid gap-2">
        {question.answers.map((answer, index) => {
          const on = chosen === index;
          return (
            <label
              key={index}
              className={cn(
                'flex min-h-[44px] items-center gap-3 rounded-md border px-3 py-2 text-sm',
                disabled ? 'cursor-not-allowed' : 'cursor-pointer',
                on
                  ? 'border-nw-violet bg-nw-violet-50 text-nw-ink'
                  : 'border-nw-line text-nw-text-2 hover:bg-nw-paper',
              )}
            >
              <input
                type="radio"
                name={'question-' + question.id}
                className="size-4 shrink-0 accent-nw-violet"
                checked={on}
                disabled={disabled}
                // Choosing the same answer again confirms a pre-filled one.
                onClick={() => on && prefillNote && onAnswer(index)}
                onChange={() => onAnswer(index)}
              />
              <span className="min-w-0 flex-1">
                {answer.label}{' '}
                {answer.alwaysHigh && (
                  <DsPill tone="bad" className="ml-2">
                    Always High
                  </DsPill>
                )}
                {answer.atLeastMedium && !answer.alwaysHigh && (
                  <DsPill tone="warn" className="ml-2">
                    At least Medium
                  </DsPill>
                )}
              </span>
              <span className="shrink-0 text-[13px] tabular-nums text-nw-text-3">
                {answer.points} {answer.points === 1 ? 'point' : 'points'}
              </span>
            </label>
          );
        })}
      </div>
      {picked?.alwaysHigh && (
        <p className="rounded-[4px] border border-amber-200 bg-nw-amber-100 px-3 py-2 text-[13px] text-nw-amber-700">
          This answer rates the person High whatever the total score.
        </p>
      )}
    </fieldset>
  );
}
