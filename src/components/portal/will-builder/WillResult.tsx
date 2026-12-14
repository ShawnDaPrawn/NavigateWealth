/**
 * One of the person's wills, after it was sent to be drafted: the wait, the
 * drafted text to read, and the issued document to print and sign.
 *
 * What it says about signing is the will's own signing statements, quoted
 * from the will, so the screen and the paper cannot disagree.
 */
import { useState } from 'react';
import { Link } from 'react-router';
import { Download, FileText, Loader2, Pencil, ShieldCheck } from 'lucide-react';

import { willsApi, WillsApiError, type WillView } from '../../../utils/wills/willsApi';
import { saveFile } from '../../../utils/platform/saveFile';
import { BrandSectionLoader } from '../../ui/brand-loader';
import { Button } from '../../ui/button';
import { PortalSheetDialog } from '../PortalSheetDialog';
import { dayInWords } from './summary';
import { useWillRecord } from './useWillRecord';
import { WillIssueList } from './WillIssueList';

interface WillResultProps {
  willId: string;
  /** Back to the questionnaire, to change an answer or to draft again. */
  onChangeAnswers: () => void;
}

const TRY_AGAIN = 'That did not work. Check your connection and try again.';

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-6">
      <h2 className="text-xl font-semibold tracking-tight text-gray-900">{title}</h2>
      <div className="mt-3 space-y-4 text-sm text-gray-700">{children}</div>
    </section>
  );
}

/** The will's words, as they will be printed. */
function WillText({ will }: { will: NonNullable<WillView['will']> }) {
  return (
    <article
      aria-label="The text of your will"
      className="rounded-2xl border border-gray-200 bg-white px-4 py-6 font-serif text-[15px] leading-relaxed text-gray-900 sm:px-10 sm:py-10"
    >
      <h3 className="text-center text-lg font-semibold uppercase tracking-wide">{will.title}</h3>
      <p className="mt-4">{will.opening}</p>
      {will.clauses.map((clause) => (
        <section key={clause.number} className="mt-6">
          <h4 className="font-sans text-sm font-semibold uppercase tracking-wide text-purple-900">
            {clause.number}. {clause.heading}
          </h4>
          {clause.paragraphs.map((paragraph, index) => (
            <p key={index} className="mt-2 flex gap-3">
              <span className="shrink-0 tabular-nums text-gray-500">
                {clause.number}.{index + 1}
              </span>
              <span className="min-w-0 break-words">{paragraph}</span>
            </p>
          ))}
        </section>
      ))}
    </article>
  );
}

export function WillResult({ willId, onChangeAnswers }: WillResultProps) {
  const { phase, view, show, reload } = useWillRecord(willId);
  const [busy, setBusy] = useState<'preview' | 'issue' | 'download' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const run = async (what: NonNullable<typeof busy>, work: () => Promise<void>) => {
    setBusy(what);
    setProblem(null);
    try {
      await work();
    } catch (error) {
      setProblem(
        error instanceof WillsApiError && error.code === 'NETWORK' ? error.message : TRY_AGAIN,
      );
    } finally {
      setBusy(null);
    }
  };

  const changeAnswers = (
    <Button type="button" variant="outline" className="h-[44px] sm:h-10" onClick={onChangeAnswers}>
      <Pencil aria-hidden="true" />
      Change my answers
    </Button>
  );

  if (phase === 'loading') {
    return <BrandSectionLoader title="Opening your will" message="Fetching it." />;
  }
  if (phase !== 'ready' || !view) {
    return (
      <Panel
        title={phase === 'missing' ? 'This will was not found' : 'Your will could not be opened'}
      >
        <p>
          {phase === 'missing'
            ? 'It may belong to another account, or the address may be incomplete.'
            : 'Check your connection and try again.'}
        </p>
        <div className="flex flex-wrap gap-2">
          {phase === 'failed' ? (
            <Button type="button" className="h-[44px] sm:h-10" onClick={reload}>
              Try again
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            className="h-[44px] sm:h-10"
            onClick={onChangeAnswers}
          >
            Back to your answers
          </Button>
        </div>
      </Panel>
    );
  }

  const reviewReasons = view.assessment.issues.filter((issue) => issue.severity === 'review');

  switch (view.status) {
    case 'drafting':
      return (
        <Panel title="Your will is being drafted">
          <p className="flex items-center gap-2" role="status">
            <Loader2 className="size-5 animate-spin text-purple-700" aria-hidden="true" />
            This usually takes a minute or two.
          </p>
          <p>
            You can leave this page. Your will is kept, and you will find it again under “Review and
            draft” in the will builder.
          </p>
        </Panel>
      );

    case 'held_for_review':
      return (
        <Panel title="An adviser is reading your will">
          <p>
            Your will is drafted. Because of the answers below, an adviser reads it before it is
            given to you. It will appear here once they have released it.
          </p>
          <WillIssueList issues={reviewReasons} />
          <div>{changeAnswers}</div>
        </Panel>
      );

    case 'needs_adviser':
      return (
        <Panel title="This will needs an adviser">
          <p>
            The draft did not pass our checks, so it has not been given to you. Your answers are
            kept. Speak to your adviser at Navigate Wealth, who can draft this will with you.
          </p>
          <div>{changeAnswers}</div>
        </Panel>
      );

    case 'failed':
      return (
        <Panel title="Your will could not be drafted this time">
          <p>
            Nothing was lost: your answers are kept. Go back to your answers and draft it again.
          </p>
          <div>
            <Button type="button" className="h-[44px] sm:h-10" onClick={onChangeAnswers}>
              Back to your answers
            </Button>
          </div>
        </Panel>
      );

    case 'ready':
      return (
        <div className="space-y-4">
          <Panel title="Your will is drafted">
            <p>
              Read every clause. If something is not what you want, change your answers and draft it
              again. When it is right, make it your will: it is then given its verification code and
              can be printed to sign.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                className="h-[44px] sm:h-10"
                disabled={busy !== null}
                onClick={() => setConfirming(true)}
              >
                <ShieldCheck aria-hidden="true" />
                Make this my will
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-[44px] sm:h-10"
                disabled={busy !== null}
                onClick={() =>
                  void run('preview', async () =>
                    saveFile(await willsApi.previewPdf(view.id), 'will-draft.pdf'),
                  )
                }
              >
                {busy === 'preview' ? (
                  <Loader2 className="animate-spin" aria-hidden="true" />
                ) : (
                  <FileText aria-hidden="true" />
                )}
                Download the draft
              </Button>
              {changeAnswers}
            </div>
            {problem ? (
              <p role="alert" className="text-red-700">
                {problem}
              </p>
            ) : null}
          </Panel>
          {view.will ? <WillText will={view.will} /> : null}

          <PortalSheetDialog
            open={confirming}
            onOpenChange={setConfirming}
            title="Make this your will?"
            description="Its wording is then fixed. To change it afterwards, you draft a new will."
            footer={
              <>
                <Button
                  type="button"
                  variant="outline"
                  className="h-[44px] sm:h-10"
                  onClick={() => setConfirming(false)}
                >
                  Not yet
                </Button>
                <Button
                  type="button"
                  className="h-[44px] sm:h-10"
                  disabled={busy !== null}
                  onClick={() =>
                    void run('issue', async () => {
                      show(await willsApi.issue(view.id));
                      setConfirming(false);
                    })
                  }
                >
                  {busy === 'issue' ? (
                    <Loader2 className="animate-spin" aria-hidden="true" />
                  ) : null}
                  Yes, make it my will
                </Button>
              </>
            }
          >
            <p className="text-sm text-gray-700">
              The document is given a verification code, printed on every page, and is kept exactly
              as it is. It has no effect until you have signed it on paper with two witnesses, as
              its last page sets out.
            </p>
            {problem ? (
              <p role="alert" className="mt-3 text-sm text-red-700">
                {problem}
              </p>
            ) : null}
          </PortalSheetDialog>
        </div>
      );

    case 'issued': {
      const issue = view.issue;
      return (
        <div className="space-y-4">
          <Panel title="Your will is ready to sign">
            {issue ? (
              <dl className="grid gap-3 sm:grid-cols-3">
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Verification code
                  </dt>
                  <dd className="mt-0.5 break-all font-mono text-base font-semibold text-purple-900">
                    {issue.code}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Issued
                  </dt>
                  <dd className="mt-0.5 text-gray-900">
                    {dayInWords(issue.issuedAt.slice(0, 10))}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Pages
                  </dt>
                  <dd className="mt-0.5 text-gray-900">{issue.pages}</dd>
                </div>
              </dl>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                className="h-[44px] sm:h-10"
                disabled={busy !== null || !issue}
                onClick={() =>
                  void run('download', async () =>
                    saveFile(
                      await willsApi.documentPdf(view.id),
                      `last-will-${issue?.code ?? 'document'}.pdf`,
                    ),
                  )
                }
              >
                {busy === 'download' ? (
                  <Loader2 className="animate-spin" aria-hidden="true" />
                ) : (
                  <Download aria-hidden="true" />
                )}
                Download your will
              </Button>
              <Button asChild variant="outline" className="h-[44px] sm:h-10">
                <Link to="/verify">
                  <ShieldCheck aria-hidden="true" />
                  Where the code is checked
                </Link>
              </Button>
            </div>
            {problem ? (
              <p role="alert" className="text-red-700">
                {problem}
              </p>
            ) : null}
          </Panel>

          {view.will ? (
            <Panel title="Signing it">
              <p>Print every page. The will is signed on paper, in ink, and says this about how:</p>
              <blockquote className="space-y-2 border-l-4 border-purple-200 pl-4 text-gray-900">
                <p>{view.will.attestation.testator}</p>
                <p>{view.will.attestation.witnesses}</p>
              </blockquote>
              <p>Keep the signed original somewhere safe, and tell your executor where it is.</p>
            </Panel>
          ) : null}

          <Panel title="If your wishes change">
            <p>A will is changed by making a new one. Change your answers and draft it again.</p>
            <div>{changeAnswers}</div>
          </Panel>
        </div>
      );
    }
  }
}
