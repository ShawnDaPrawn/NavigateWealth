/**
 * The will builder (client portal): the questionnaire a person answers to
 * have their will drafted.
 *
 * One step at a time, in the order `readQuestionnaire` gives, which leaves
 * out a step that does not apply to this person. Answers are kept on the
 * server as they are given (`useWillQuestionnaire`), so the questionnaire
 * opens where it was left, on any device.
 *
 * The step is in the address (`?step=family`), so the browser's back button
 * and a phone's back gesture go to the step before.
 *
 * Phone and desktop (GUIDELINES §8.7): the steps are a rail beside the form
 * on a desktop and a sheet behind "All steps" on a phone; Back and Continue
 * are held at the bottom of a phone's screen, clear of the home indicator.
 *
 * The screen itself (`WillQuestionnaireScreen`) is also the visitor's, on the
 * Get a Quote page (`VisitorWillPage`): the same steps, kept on the visitor's
 * device, with a last step that asks them to sign in instead of drafting.
 */
import { useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ArrowLeft, ArrowRight, ListChecks, Scroll } from 'lucide-react';

import {
  firstUnanswered,
  gapsOn,
  issuesOn,
  type QuestionStep,
  type StepId,
} from '../../../shared/wills/questionnaire/reading';
import { useAuth } from '../../auth/AuthContext';
import { BrandSectionLoader } from '../../ui/brand-loader';
import { Button } from '../../ui/button';
import { PortalPageHeader } from '../PortalPageHeader';
import { PortalSheetDialog } from '../PortalSheetDialog';
import { STEP_LABELS, isQuestionStep } from './labels';
import { BequestsStep } from './steps/BequestsStep';
import { CircumstancesStep } from './steps/CircumstancesStep';
import { ExecutorStep } from './steps/ExecutorStep';
import { FamilyStep } from './steps/FamilyStep';
import { GuardiansStep } from './steps/GuardiansStep';
import { MinorsStep } from './steps/MinorsStep';
import { ResidueStep } from './steps/ResidueStep';
import { ReviewStep } from './steps/ReviewStep';
import type { StepProps } from './steps/types';
import { YouStep } from './steps/YouStep';
import {
  useWillQuestionnaire,
  type SaveState,
  type WillQuestionnaire,
} from './useWillQuestionnaire';
import { VisitorAnswersNotice } from './VisitorAnswersNotice';
import { WillIssueList } from './WillIssueList';
import { WillResult } from './WillResult';
import { WillStepList } from './WillStepList';

/** The question steps. The review, which asks nothing, is drawn by `ReviewStep`. */
const STEP_VIEWS: Partial<Record<QuestionStep, ComponentType<StepProps>>> = {
  you: YouStep,
  family: FamilyStep,
  executor: ExecutorStep,
  guardians: GuardiansStep,
  bequests: BequestsStep,
  residue: ResidueStep,
  minors: MinorsStep,
  circumstances: CircumstancesStep,
};

export const ESTATE_PLANNING_PATH = '/dashboard/estate-planning';

const SAVE_WORDS: Record<SaveState, string> = {
  idle: '',
  saving: 'Saving your answers',
  saved: 'Your answers are saved',
  failed: 'Your last answers are not saved yet',
};

const DEVICE_SAVE_WORDS: Record<SaveState, string> = {
  idle: '',
  saving: '',
  saved: 'Your answers are kept on this device',
  failed: 'This browser would not keep your answers',
};

/** Where the header's back button goes. */
export interface BackTo {
  href: string;
  label: string;
}

const TO_ESTATE_PLANNING: BackTo = { href: ESTATE_PLANNING_PATH, label: 'Estate planning' };

function BackButton({ to }: { to: BackTo }) {
  return (
    <Button
      asChild
      variant="outline"
      className="h-[44px] border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white sm:h-10"
    >
      <Link to={to.href}>
        <ArrowLeft aria-hidden="true" />
        {to.label}
      </Link>
    </Button>
  );
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-xl px-4 py-12 text-center sm:px-6">
      <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
      <div className="mt-2 space-y-4 text-sm text-gray-600">{children}</div>
    </div>
  );
}

export function WillBuilderPage() {
  const { user } = useAuth();
  const questionnaire = useWillQuestionnaire(user?.id);
  return <WillQuestionnaireScreen questionnaire={questionnaire} backTo={TO_ESTATE_PLANNING} />;
}

interface WillQuestionnaireScreenProps {
  questionnaire: WillQuestionnaire;
  backTo: BackTo;
  /**
   * For a visitor who has not signed in: what ends the review, in place of
   * the button that has the will drafted. Answers are then said to be kept
   * on the device, and no will can be opened.
   */
  visitorFinish?: ReactNode;
}

export function WillQuestionnaireScreen({
  questionnaire,
  backTo,
  visitorFinish,
}: WillQuestionnaireScreenProps) {
  const { phase, working, reading, update, saveNow, saveState, fromProfile, visitorAnswers } =
    questionnaire;

  const [params, setParams] = useSearchParams();
  const [stepsOpen, setStepsOpen] = useState(false);
  /** The steps the person has tried to leave with a question still open. */
  const [tried, setTried] = useState<ReadonlySet<StepId>>(new Set());
  const heading = useRef<HTMLHeadingElement>(null);

  const steps = useMemo(
    () => reading.steps.filter((step) => step === 'review' || STEP_VIEWS[step]),
    [reading.steps],
  );
  // Where the questionnaire opens when the address names no step: the first
  // step with a question open. It is chosen once. Worked out afresh on every
  // answer, it would move the person on the moment a step's last question
  // was answered, before they pressed Continue.
  const opensAt = useRef<StepId | null>(null);
  if (phase === 'ready' && opensAt.current === null) opensAt.current = firstUnanswered(reading);
  const asked = params.get('step') as StepId | null;
  const current: StepId =
    asked && steps.includes(asked)
      ? asked
      : opensAt.current && steps.includes(opensAt.current)
        ? opensAt.current
        : steps[0];
  const index = steps.indexOf(current);

  const go = (step: StepId) => {
    setStepsOpen(false);
    setParams({ step }, { replace: false });
    void saveNow();
  };
  /** One of the person's wills, in place of the questionnaire. */
  const willId = visitorFinish ? null : params.get('will');
  const saveWords = visitorFinish ? DEVICE_SAVE_WORDS : SAVE_WORDS;
  const openWill = (id: string) => setParams({ will: id }, { replace: false });

  // A new step starts at its heading, for the eye and for a screen reader.
  // The page opens at the top, with the step the person was on: moving to
  // its heading then would tuck the page's own header under the site's.
  const shownStep = useRef<StepId | null>(null);
  useEffect(() => {
    if (phase !== 'ready') return;
    const first = shownStep.current === null;
    if (shownStep.current === current) return;
    shownStep.current = current;
    if (first) return;
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: 'start' });
  }, [current, phase]);

  const header = (
    <PortalPageHeader
      compact
      icon={Scroll}
      title="Your will"
      subtitle="Answer the questions and your will is drafted from them, ready to print and sign."
      actions={<BackButton to={backTo} />}
    />
  );

  if (phase !== 'ready') {
    return (
      <div className="min-h-[60dvh] bg-[#f8f9fb]">
        {header}
        {phase === 'loading' ? (
          <BrandSectionLoader title="Opening your will" message="Fetching your answers." />
        ) : phase === 'unavailable' ? (
          <Notice title="The will builder is not available yet">
            <p>We will let you know when you can draft your will here.</p>
            <Button asChild className="h-[44px] sm:h-10">
              <Link to={backTo.href}>Back to {backTo.label.toLowerCase()}</Link>
            </Button>
          </Notice>
        ) : (
          <Notice title="Your will could not be opened">
            <p>Your answers are safe. Check your connection and try again.</p>
            <Button type="button" className="h-[44px] sm:h-10" onClick={questionnaire.reload}>
              Try again
            </Button>
          </Notice>
        )}
      </div>
    );
  }

  if (willId) {
    return (
      <div className="min-h-[60dvh] bg-[#f8f9fb]">
        {header}
        <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 lg:py-8">
          <WillResult willId={willId} onChangeAnswers={() => go('review')} />
        </div>
      </div>
    );
  }

  const View = isQuestionStep(current) ? STEP_VIEWS[current] : undefined;
  const gaps = gapsOn(reading, current);
  const showGaps = tried.has(current);
  const messageFor = (field: string) =>
    showGaps ? gaps.find((gap) => gap.field === field)?.message : undefined;
  const next = steps[index + 1];
  const previous = steps[index - 1];

  const onContinue = () => {
    if (gaps.length > 0) {
      setTried((before) => new Set(before).add(current));
      return;
    }
    if (next) go(next);
  };

  return (
    <div className="min-h-[60dvh] bg-[#f8f9fb]">
      {header}

      <div className="mx-auto grid max-w-screen-xl gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:px-8 lg:py-8">
        <aside className="hidden lg:block">
          <div className="sticky top-24 rounded-2xl border border-gray-200 bg-white p-3">
            <WillStepList steps={steps} reading={reading} current={current} onGo={go} />
          </div>
        </aside>

        <main className="min-w-0">
          {visitorAnswers === 'set_aside' ? (
            <VisitorAnswersNotice
              onUse={questionnaire.takeVisitorAnswers}
              onDrop={questionnaire.dropVisitorAnswers}
            />
          ) : null}
          <div className="mb-3 flex items-center justify-between gap-3 lg:hidden">
            <p className="text-sm font-medium text-gray-700">
              Step {index + 1} of {steps.length}
            </p>
            <Button
              type="button"
              variant="outline"
              className="h-[44px]"
              onClick={() => setStepsOpen(true)}
            >
              <ListChecks aria-hidden="true" />
              All steps
            </Button>
          </div>
          <div
            className="mb-4 h-1.5 overflow-hidden rounded-full bg-gray-200 lg:hidden"
            role="progressbar"
            aria-label="Steps done"
            aria-valuemin={1}
            aria-valuemax={steps.length}
            aria-valuenow={index + 1}
          >
            <div
              className="h-full rounded-full bg-purple-600 transition-[width]"
              style={{ width: `${((index + 1) / steps.length) * 100}%` }}
            />
          </div>

          <section className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-6">
            <h2
              ref={heading}
              tabIndex={-1}
              className="scroll-mt-28 text-xl font-semibold tracking-tight text-gray-900 focus:outline-none focus-visible:outline-none"
            >
              {STEP_LABELS[current].title}
            </h2>
            <p className="mt-1 text-sm text-gray-600">{STEP_LABELS[current].intro}</p>

            {(fromProfile || visitorAnswers === 'brought') &&
            (current === 'you' || current === 'family') ? (
              <p className="mt-4 rounded-xl border border-purple-200 bg-purple-50/60 px-3.5 py-3 text-sm text-gray-800">
                {visitorAnswers === 'brought'
                  ? 'We brought over the answers you gave before you signed in.'
                  : 'We filled in what your profile says.'}{' '}
                Check each answer and change anything that is not right.
              </p>
            ) : null}

            <div className="mt-6">
              {View ? (
                <View working={working} reading={reading} update={update} messageFor={messageFor} />
              ) : (
                <ReviewStep
                  working={working}
                  reading={reading}
                  steps={steps}
                  onGo={go}
                  onOpenWill={openWill}
                  saveNow={saveNow}
                  visitorFinish={visitorFinish}
                />
              )}
            </div>

            {View ? (
              <div className="mt-6">
                <WillIssueList issues={issuesOn(reading, current)} />
              </div>
            ) : null}

            {showGaps && gaps.length > 0 ? (
              <p role="alert" className="mt-6 text-sm font-medium text-red-700">
                {gaps.length === 1
                  ? 'One question on this step is still open.'
                  : `${gaps.length} questions on this step are still open.`}
              </p>
            ) : null}
          </section>

          <div className="sticky bottom-0 z-10 -mx-4 mt-4 border-t border-gray-200 bg-white/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
            <div className="flex items-center justify-between gap-3">
              <p className="hidden text-sm text-gray-500 sm:block" role="status">
                {saveWords[saveState]}
              </p>
              <div className="flex w-full gap-2 sm:w-auto">
                {previous ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="h-[48px] flex-1 sm:h-10 sm:flex-none"
                    onClick={() => go(previous)}
                  >
                    <ArrowLeft aria-hidden="true" />
                    Back
                  </Button>
                ) : null}
                {next ? (
                  <Button
                    type="button"
                    className="h-[48px] flex-1 sm:h-10 sm:flex-none"
                    onClick={onContinue}
                  >
                    Continue
                    <ArrowRight aria-hidden="true" />
                  </Button>
                ) : null}
              </div>
            </div>
            <p className="mt-2 text-center text-xs text-gray-500 sm:hidden" role="status">
              {saveWords[saveState]}
            </p>
          </div>
        </main>
      </div>

      <PortalSheetDialog open={stepsOpen} onOpenChange={setStepsOpen} title="All steps">
        <WillStepList steps={steps} reading={reading} current={current} onGo={go} />
      </PortalSheetDialog>
    </div>
  );
}

export default WillBuilderPage;
