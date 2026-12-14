/**
 * The last step: the answers read back, what the rules say about them, and
 * the button that has the will drafted.
 *
 * Nothing is drafted while a question is open or the rules refuse an answer;
 * the step then says where to go instead.
 *
 * A visitor who has not signed in has nothing drafted here: `visitorFinish`
 * takes the place of the drafting, and no wills are looked for.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { AlertCircle, FileText, Loader2, Pencil, UserCheck } from 'lucide-react';

import {
  gapsOn,
  issuesOn,
  type QuestionnaireReading,
  type QuestionStep,
  type StepId,
} from '../../../../shared/wills/questionnaire/reading';
import type { WillWorking } from '../../../../shared/wills/questionnaire/working';
import { willsApi, WillsApiError, type WillSummary } from '../../../../utils/wills/willsApi';
import { Button } from '../../../ui/button';
import { STEP_LABELS, isQuestionStep } from '../labels';
import { dayInWords, summarise } from '../summary';
import { WillIssueList } from '../WillIssueList';

interface ReviewStepProps {
  working: WillWorking;
  reading: QuestionnaireReading;
  /** The question steps this person is asked, in order. */
  steps: readonly StepId[];
  onGo: (step: StepId) => void;
  /** Opens one of the person's wills. */
  onOpenWill: (willId: string) => void;
  /** Keeps the answers before they are sent to be drafted. */
  saveNow: () => Promise<boolean>;
  /** For a visitor: what ends the step, in place of drafting. */
  visitorFinish?: ReactNode;
}

const STATUS_WORDS: Record<WillSummary['status'], string> = {
  drafting: 'is being drafted',
  ready: 'is drafted and waiting for you to read it',
  held_for_review: 'is with an adviser',
  needs_adviser: 'needs an adviser',
  failed: 'could not be drafted',
  issued: 'was issued',
};

const COULD_NOT_START =
  'Your will could not be sent for drafting. Your answers are kept. Try again in a moment.';
const COULD_NOT_SAVE =
  'Your latest answers could not be saved, so your will was not sent for drafting. Check your connection and try again.';

export function ReviewStep({
  working,
  reading,
  steps,
  onGo,
  onOpenWill,
  saveNow,
  visitorFinish,
}: ReviewStepProps) {
  const visitor = visitorFinish !== undefined;
  const [latest, setLatest] = useState<WillSummary | null>(null);
  const [sending, setSending] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  // The person's newest will, if they have one: a draft made in an earlier
  // sitting is found again here.
  useEffect(() => {
    if (visitor) return;
    let cancelled = false;
    willsApi
      .list()
      .then(({ wills }) => {
        if (!cancelled) setLatest(wills[0] ?? null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [visitor]);

  const questionSteps = steps.filter(isQuestionStep);
  const open = questionSteps.filter((step) => gapsOn(reading, step).length > 0);
  const blockers = reading.issues.filter((issue) => issue.severity === 'blocker');
  const answers = reading.answers;
  const held = reading.assessment?.heldForReview === true;

  const draft = async () => {
    if (!answers || sending) return;
    setSending(true);
    setRefusal(null);
    try {
      // A draft is made only from answers that are kept: the builder opens
      // from the kept answers, so "Change my answers" must find these.
      if (!(await saveNow())) {
        setRefusal(COULD_NOT_SAVE);
        setSending(false);
        return;
      }
      const will = await willsApi.draft(answers);
      onOpenWill(will.id);
    } catch (error) {
      const known = error instanceof WillsApiError ? error : null;
      const running = known?.code === 'WILL_DRAFT_IN_PROGRESS' ? known.details.willId : null;
      if (typeof running === 'string') {
        onOpenWill(running);
        return;
      }
      setRefusal(
        known && ['TOO_MANY_DRAFTS', 'ANSWERS_BLOCKED', 'NETWORK'].includes(known.code)
          ? known.message
          : COULD_NOT_START,
      );
      setSending(false);
    }
  };

  return (
    <div className="space-y-8">
      {latest ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-purple-200 bg-purple-50/60 px-3.5 py-3">
          <p className="min-w-0 text-sm text-gray-800">
            Your will of {dayInWords(latest.createdAt.slice(0, 10))} {STATUS_WORDS[latest.status]}
            {latest.issue ? `, with the code ${latest.issue.code}` : ''}.
          </p>
          <Button
            type="button"
            variant="outline"
            className="h-[44px] sm:h-10"
            onClick={() => onOpenWill(latest.id)}
          >
            <FileText aria-hidden="true" />
            Open it
          </Button>
        </div>
      ) : null}

      {open.length > 0 ? (
        <section aria-labelledby="will-open-heading" className="space-y-3">
          <h3 id="will-open-heading" className="text-base font-semibold text-gray-900">
            Still to answer
          </h3>
          <p className="text-sm text-gray-600">
            {visitor
              ? 'You can answer them now, or after you sign in.'
              : 'Your will can be drafted once every question is answered.'}
          </p>
          <ul className="space-y-2">
            {open.map((step) => (
              <li key={step}>
                <Button
                  type="button"
                  variant="outline"
                  className="h-auto min-h-[44px] w-full justify-start whitespace-normal text-left"
                  onClick={() => onGo(step)}
                >
                  <AlertCircle className="text-red-700" aria-hidden="true" />
                  {STEP_LABELS[step].title}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="will-answers-heading" className="space-y-3">
        <h3 id="will-answers-heading" className="text-base font-semibold text-gray-900">
          Your answers
        </h3>
        <ul className="space-y-3">
          {questionSteps.map((step) => (
            <li key={step} className="rounded-xl border border-gray-200 bg-white px-3.5 py-3">
              <div className="flex items-start justify-between gap-3">
                <h4 className="min-w-0 text-sm font-semibold text-gray-900">
                  {STEP_LABELS[step].title}
                </h4>
                <Button
                  type="button"
                  variant="ghost"
                  className="-my-1.5 h-[44px] shrink-0 sm:h-10"
                  aria-label={`Change: ${STEP_LABELS[step].title}`}
                  onClick={() => onGo(step)}
                >
                  <Pencil aria-hidden="true" />
                  Change
                </Button>
              </div>
              <ul className="mt-1 space-y-0.5 text-sm text-gray-700">
                {summarise(working, step as QuestionStep).map((line, index) => (
                  <li key={index} className="break-words">
                    {line}
                  </li>
                ))}
              </ul>
              {issuesOn(reading, step).length > 0 ? (
                <div className="mt-3">
                  <WillIssueList issues={issuesOn(reading, step)} />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      {visitor ? visitorFinish : null}

      {!visitor && open.length === 0 ? (
        <section aria-labelledby="will-draft-heading" className="space-y-3">
          <h3 id="will-draft-heading" className="text-base font-semibold text-gray-900">
            Draft your will
          </h3>
          {blockers.length > 0 || !answers ? (
            <p role="alert" className="flex items-start gap-2 text-sm text-red-700">
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>
                {blockers.length === 1
                  ? 'One answer above is marked “To fix”. Your will can be drafted once it is put right.'
                  : 'Some answers above are marked “To fix”. Your will can be drafted once they are put right.'}
              </span>
            </p>
          ) : (
            <>
              {held ? (
                <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-gray-800">
                  <UserCheck className="mt-0.5 size-5 shrink-0 text-amber-700" aria-hidden="true" />
                  <span>
                    Because of some of your answers, an adviser reads your will before it is given
                    to you.
                  </span>
                </p>
              ) : null}
              <p className="text-sm text-gray-600">
                Your will is written from these answers. It usually takes a minute or two.
                {held
                  ? ''
                  : ' You read it before anything is final, and you can still change your answers.'}
              </p>
              <Button
                type="button"
                className="h-[48px] w-full sm:h-10 sm:w-auto"
                disabled={sending}
                onClick={() => void draft()}
              >
                {sending ? (
                  <Loader2 className="animate-spin" aria-hidden="true" />
                ) : (
                  <FileText aria-hidden="true" />
                )}
                Draft my will
              </Button>
              {refusal ? (
                <p role="alert" className="text-sm text-red-700">
                  {refusal}
                </p>
              ) : null}
            </>
          )}
        </section>
      ) : null}
    </div>
  );
}
