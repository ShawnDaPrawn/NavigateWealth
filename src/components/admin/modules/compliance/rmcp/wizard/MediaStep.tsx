/**
 * Step 4: adverse media. An AI-assisted web search proposes results; a person
 * decides on each one. The ID number is never sent.
 */
import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { Textarea } from '../../../../../ui/textarea';
import {
  DsButton,
  DsCard,
  DsCardBody,
  DsCardHead,
  DsMeta,
  DsPill,
  DsState,
  Notice,
  type DsTone,
} from '../../../../layout/page';
import {
  currentRating,
  requirementsForBand,
  type MediaFinding,
} from '../../../../../../shared/compliance';
import { complianceApi, errorText, type MediaAction } from '../../api';
import { formatDateTime, plural } from '../../format';
import { useReportMutation } from '../../hooks';
import { Facts, Field } from '../../parts';
import { httpsUrl } from '../reportHelpers';
import { LinkButton, Working, type StepProps } from './shared';

const AI_VIEW: Record<MediaFinding['aiView'], { label: string; tone: DsTone }> = {
  relevant: { label: 'AI: likely relevant', tone: 'bad' },
  possibly: { label: 'AI: possibly relevant', tone: 'warn' },
  not_adverse: { label: 'AI: not adverse', tone: 'neutral' },
};

const HAND_PREFIX = 'Searched by hand: ';

type Form = 'skip' | 'manual' | null;

export function MediaStep({ report, framework, person, entity, readOnly, flush }: StepProps) {
  const media = report.adverseMedia;
  const { band } = currentRating(report, framework, entity);
  const required = requirementsForBand(framework, band).some(
    (r) => r.id === 'media' && r.need === 'required',
  );
  const [form, setForm] = useState<Form>(null);
  const [reason, setReason] = useState('');
  const [asked, setAsked] = useState(false);

  const act = useReportMutation((input: MediaAction) =>
    complianceApi.adverseMedia(report.id, input),
  );
  const decide = useReportMutation(
    (input: { findingId: string; decision: MediaFinding['decision'] }) =>
      complianceApi.decideFinding(report.id, input.findingId, input.decision),
  );
  const running = act.isPending && act.variables?.action === 'run';

  const send = async (input: MediaAction, done: string) => {
    if (!(await flush())) return;
    act.mutate(input, {
      onSuccess: (next) => {
        setForm(null);
        setReason('');
        setAsked(false);
        if (next.adverseMedia.status === 'unavailable') {
          toast.error('The adverse media check could not run.');
        } else toast.success(done);
      },
      onError: (e) => toast.error(errorText(e)),
    });
  };

  const run = () =>
    void send(
      {
        action: 'run',
        subject: {
          name: report.subjectName,
          ...(person?.city ? { city: person.city } : {}),
          ...(person?.occupation ? { occupation: person.occupation } : {}),
        },
      },
      'Adverse media check finished',
    );

  const submitForm = () => {
    setAsked(true);
    if (!form || !reason.trim()) return;
    void send(
      { action: form, reason: reason.trim() },
      form === 'skip' ? 'Adverse media check skipped' : 'Your search is recorded',
    );
  };

  const reset = () => void send({ action: 'reset' }, 'Adverse media check reset');

  const decideFinding = (finding: MediaFinding, decision: MediaFinding['decision']) =>
    decide.mutate(
      { findingId: finding.id, decision },
      { onError: (e) => toast.error(errorText(e)) },
    );

  const need = required ? (
    <DsPill tone="warn">Required for this rating</DsPill>
  ) : (
    <DsPill>Optional for this rating</DsPill>
  );

  const reasonForm = form && (
    <div className="grid gap-3 rounded-md border border-nw-line p-4">
      <Field
        label={form === 'skip' ? 'Reason for skipping' : 'What you searched and what you found'}
        hint={
          form === 'skip'
            ? 'For example: checked within the last 12 months.'
            : 'Name the search engine or sources, the words you searched and the outcome.'
        }
        htmlFor="media-reason"
        error={asked && !reason.trim() ? 'Give a reason.' : undefined}
      >
        <Textarea
          id="media-reason"
          value={reason}
          maxLength={600}
          onChange={(e) => setReason(e.target.value)}
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        <DsButton variant="primary" disabled={act.isPending} onClick={submitForm}>
          {form === 'skip' ? 'Skip the check' : 'Record my search'}
        </DsButton>
        <DsButton
          disabled={act.isPending}
          onClick={() => {
            setForm(null);
            setAsked(false);
          }}
        >
          Cancel
        </DsButton>
      </div>
    </div>
  );

  const choices = !readOnly && !running && !form && (
    <div className="flex flex-wrap items-center gap-2">
      <DsButton variant="primary" disabled={act.isPending} onClick={run}>
        {media.status === 'unavailable' ? 'Try again' : 'Run adverse media check'}
      </DsButton>
      <DsButton disabled={act.isPending} onClick={() => setForm('manual')}>
        I searched by hand
      </DsButton>
      {!required && (
        <DsButton disabled={act.isPending} onClick={() => setForm('skip')}>
          Skip this check
        </DsButton>
      )}
    </div>
  );

  const progress = running && (
    <div className="grid gap-1">
      <Working>Searching news, court records and regulator notices.</Working>
      <DsMeta>This can take up to a minute. Keep this page open until it finishes.</DsMeta>
    </div>
  );

  if (media.status === 'not_run' || media.status === 'unavailable') {
    return (
      <DsCard>
        <DsCardHead title="Adverse media check" actions={need} />
        <DsCardBody className="grid gap-4">
          {media.status === 'unavailable' && (
            <Notice kind="error" title="The check could not run.">
              {media.error || 'The search service did not answer.'} Nothing was searched, so this is
              not a clear result. Try again, or search by hand and record what you found.
            </Notice>
          )}
          <p className="text-sm text-nw-text-2">
            An AI-assisted web search looks for news, court records and regulator notices about{' '}
            <span className="font-semibold text-nw-ink">{report.subjectName}</span> that concern
            financial crime, fraud, corruption or sanctions. The results are leads, not findings:
            the AI can be wrong and many people share a name, so you decide on every result.
          </p>
          <Facts
            items={[
              {
                label: 'Sent to the AI',
                value: 'Name, city and occupation only. Never the ID number.',
              },
              { label: 'Looks back', value: '10 years' },
              { label: 'Takes', value: 'Up to a minute' },
              {
                label: 'If something relevant is found',
                value: 'Marking a result relevant raises the rating to High.',
              },
            ]}
          />
          {progress}
          {choices}
          {reasonForm}
          {required && !readOnly && (
            <DsMeta>The current rating requires this check, so it cannot be skipped.</DsMeta>
          )}
        </DsCardBody>
      </DsCard>
    );
  }

  if (media.status === 'skipped') {
    return (
      <DsCard>
        <DsCardHead title="Adverse media check" actions={<DsPill>Skipped</DsPill>} />
        <DsCardBody className="grid gap-3">
          <p className="text-sm text-nw-text-2">
            Skipped{media.ranBy ? ` by ${media.ranBy}` : ''}
            {media.ranAt ? ` on ${formatDateTime(media.ranAt)}` : ''}: {media.skipReason}
          </p>
          {required && (
            <Notice kind="attention" title="The rating now requires this check.">
              Run it, or search by hand, before the report can be finalised.
            </Notice>
          )}
          {progress}
          {!readOnly && !running && (
            <div>
              <DsButton size="sm" disabled={act.isPending} onClick={reset}>
                Run it after all
              </DsButton>
            </div>
          )}
        </DsCardBody>
      </DsCard>
    );
  }

  const byHand = media.skipReason.startsWith(HAND_PREFIX);
  const waiting = media.findings.filter((f) => f.aiView !== 'not_adverse' && !f.decision).length;
  const relevant = media.findings.filter((f) => f.decision === 'relevant').length;

  return (
    <DsCard>
      <DsCardHead
        title="Adverse media check"
        actions={
          relevant ? (
            <DsPill tone="bad">{plural(relevant, 'relevant result')}</DsPill>
          ) : waiting ? (
            <DsPill tone="warn">
              {waiting === 1 ? '1 needs your decision' : `${waiting} need your decision`}
            </DsPill>
          ) : (
            <DsPill tone="ok">Nothing adverse</DsPill>
          )
        }
      />
      <DsCardBody className="grid gap-3">
        <DsMeta>
          {byHand ? 'Searched by hand' : 'AI-assisted search'}
          {media.ranBy ? ` by ${media.ranBy}` : ''}
          {media.ranAt ? ` on ${formatDateTime(media.ranAt)}` : ''}
          {byHand ? '' : ` · ${plural(media.findings.length, 'result')}`}
        </DsMeta>
        {byHand && (
          <p className="text-sm text-nw-text-2">{media.skipReason.slice(HAND_PREFIX.length)}</p>
        )}
        {relevant > 0 && (
          <Notice kind="attention" title="A relevant result raises the rating to High.">
            The key individual must approve the report before it is final.
          </Notice>
        )}
      </DsCardBody>

      {!byHand && media.findings.length === 0 && (
        <DsState title="The search found nothing adverse">
          No news, court record or regulator notice about this person was returned.
        </DsState>
      )}

      {media.findings.length > 0 && (
        <ul
          aria-label="Results"
          className="divide-y divide-nw-line-soft border-t border-nw-line-soft"
        >
          {media.findings.map((finding) => (
            <Finding
              key={finding.id}
              finding={finding}
              readOnly={readOnly}
              busy={decide.isPending}
              onDecide={(decision) => decideFinding(finding, decision)}
            />
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-nw-line-soft px-5 py-3">
        <DsMeta>
          {byHand
            ? 'Your own search is the record.'
            : 'AI summaries can be wrong. The article itself is the evidence.'}
        </DsMeta>
        {!readOnly && (
          <DsButton size="sm" disabled={act.isPending} onClick={reset}>
            Reset the check
          </DsButton>
        )}
      </div>
    </DsCard>
  );
}

function Finding({
  finding,
  readOnly,
  busy,
  onDecide,
}: {
  finding: MediaFinding;
  readOnly: boolean;
  busy: boolean;
  onDecide: (decision: MediaFinding['decision']) => void;
}) {
  const view = AI_VIEW[finding.aiView] ?? AI_VIEW.possibly;
  const link = httpsUrl(finding.url);
  return (
    <li className="grid gap-2 px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 flex-1 basis-60 text-sm font-semibold text-nw-ink">{finding.title}</p>
        <DsPill tone={view.tone}>{view.label}</DsPill>
      </div>
      <DsMeta>
        {[finding.source, finding.date].filter(Boolean).join(' · ') || 'Source not given'}
      </DsMeta>
      <p className="text-sm text-nw-text-2">{finding.summary}</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {finding.decision ? (
          <>
            <span className="text-[13px] text-nw-text-2">
              Marked {finding.decision === 'relevant' ? 'relevant' : 'not relevant'}
              {finding.decidedBy ? ` by ${finding.decidedBy}` : ''}.
            </span>
            {!readOnly && (
              <LinkButton disabled={busy} onClick={() => onDecide('')}>
                Change
              </LinkButton>
            )}
          </>
        ) : readOnly ? (
          <span className="text-[13px] text-nw-text-3">Waiting for a decision.</span>
        ) : (
          <>
            <DsButton size="sm" disabled={busy} onClick={() => onDecide('dismissed')}>
              Dismiss
            </DsButton>
            <DsButton size="sm" disabled={busy} onClick={() => onDecide('relevant')}>
              Relevant
            </DsButton>
          </>
        )}
        <span className="grow" />
        {link ? (
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-nw-violet underline underline-offset-2 sm:min-h-0"
          >
            Read the article
            <ExternalLink className="size-3.5" aria-hidden="true" />
          </a>
        ) : (
          finding.url && <DsMeta>No safe link was given for this result.</DsMeta>
        )}
      </div>
    </li>
  );
}
