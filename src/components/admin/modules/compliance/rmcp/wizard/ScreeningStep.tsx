/**
 * Step 3: screening against the sanctions and politically exposed persons
 * lists. Every possible match waits for a person's decision and reason.
 */
import { useState } from 'react';
import { toast } from 'sonner';
import { Textarea } from '../../../../../ui/textarea';
import {
  DsButton,
  DsCard,
  DsCardBody,
  DsCardHead,
  DsMeta,
  DsPill,
  Notice,
  useConfirm,
} from '../../../../layout/page';
import {
  LIST_TYPE_LABELS,
  checkSaIdNumber,
  entityScreeningSubjects,
  isEntityKind,
  type HitDecision,
  type ScreeningHit,
} from '../../../../../../shared/compliance';
import { complianceApi, errorText, type ScreenWho } from '../../api';
import { formatDate, formatDateTime, plural } from '../../format';
import { useReportMutation } from '../../hooks';
import { Facts, Field } from '../../parts';
import { LinkButton, Working, type StepProps } from './shared';

export function ScreeningStep({ report, person, entity, pages, readOnly, flush }: StepProps) {
  const { confirm, confirmDialog } = useConfirm();
  const screen = useReportMutation(
    async (who: ScreenWho) => (await complianceApi.screen(report.id, who)).report,
  );
  const decide = useReportMutation(
    (input: { hitId: string; decision: HitDecision; reason: string }) =>
      complianceApi.decideHit(report.id, input.hitId, input.decision, input.reason),
  );

  const idNumber = report.identity.idNumber.trim();
  const dob =
    person?.dateOfBirth ||
    (report.identity.idType === 'sa-id' && idNumber ? checkSaIdNumber(idNumber).dob : '');
  const who: ScreenWho = {
    name: report.subjectName,
    ...(dob ? { dob } : {}),
    ...(idNumber ? { idNumber } : {}),
  };

  // A company or trust: the server screens the entity and everyone behind it
  // from the stored record, whatever this request names.
  const forEntity = isEntityKind(report.subjectKind);
  const parties = entity ? entityScreeningSubjects(entity) : [];

  const screening = report.screening;
  const emptyLists = (screening?.lists ?? []).filter((l) => l.entries === 0);
  const hits = screening?.hits ?? [];

  const run = async () => {
    if (!(await flush())) return;
    screen.mutate(who, {
      onSuccess: (next) => {
        const found = next.screening?.hits.length ?? 0;
        toast.success(
          found
            ? `Screening found ${plural(found, 'possible match', 'possible matches')}`
            : 'Screening found no matches',
        );
      },
      onError: (e) => toast.error(errorText(e)),
    });
  };

  const decideHit = async (hit: ScreeningHit, decision: HitDecision, reason: string) => {
    if (decision === 'confirmed' && hit.listType === 'sanctions') {
      const ok = await confirm({
        title: 'Confirm a sanctions match?',
        description: hit.concerns
          ? `This stops the report on ${report.subjectName}. The relationship may not start or continue, and the compliance officer must report to the FIC. Only confirm when you are sure the entry is ${hit.concerns.name}.`
          : 'This stops the report. The relationship may not start or continue, and the compliance officer must report to the FIC. Only confirm when you are sure this is the same person.',
        confirmLabel: 'Confirm the match',
        destructive: true,
      });
      if (!ok) return;
    }
    if (!(await flush())) return;
    decide.mutate(
      { hitId: hit.id, decision, reason },
      {
        onSuccess: (next) => {
          if (next.status === 'stopped')
            toast.error('Sanctions match confirmed. The report is stopped.');
          else if (decision === 'open') toast.success('Decision reopened');
          else toast.success(decision === 'cleared' ? 'Match ruled out' : 'Match confirmed');
        },
        onError: (e) => toast.error(errorText(e)),
      },
    );
  };

  return (
    <>
      <DsCard>
        <DsCardHead
          title="Sanctions and politically exposed persons"
          actions={
            !readOnly && (
              <DsButton
                variant={screening ? 'default' : 'primary'}
                size={screening ? 'sm' : 'default'}
                disabled={screen.isPending || (forEntity && !entity)}
                onClick={() => void run()}
              >
                {screening ? 'Run again' : 'Run screening'}
              </DsButton>
            )
          }
        />
        <DsCardBody className="grid gap-4">
          {forEntity && (
            <div>
              <p className="mb-2 text-sm font-medium text-nw-ink">Who will be screened</p>
              {entity ? (
                <ul aria-label="Who will be screened" className="grid gap-1 text-sm text-nw-text-2">
                  {parties.map((p) => (
                    <li key={p.party.personId || 'entity'}>
                      <b className="font-semibold text-nw-ink">{p.name}</b>
                      {p.aliases?.length ? `, also as ${p.aliases.join(', ')}` : ''} ·{' '}
                      {p.party.role}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-red-700">
                  The {report.subjectKind} record could not be found, so there is nobody to screen.
                </p>
              )}
              <p className="mt-2 text-[13px] text-nw-text-3">
                The {report.subjectKind} is screened under its registered and trading names, and
                every person recorded behind it is screened in the same run. Each possible match
                says whom it concerns. Add or correct people on step 2, then run screening again.
              </p>
            </div>
          )}
          <div className={forEntity ? 'hidden' : undefined}>
            <p className="mb-2 text-sm font-medium text-nw-ink">Who will be screened</p>
            <Facts
              items={[
                { label: 'Name', value: who.name },
                { label: 'Date of birth', value: dob ? formatDate(dob) : 'Not known' },
                { label: 'ID or passport number', value: idNumber || 'Not entered' },
              ]}
              className="sm:grid-cols-3"
            />
            <p className="mt-2 text-[13px] text-nw-text-3">
              The name is compared with every entry on every list. The date of birth and number help
              rule out people who only share a name. Change them on the Identity step.
            </p>
          </div>
          {screen.isPending && <Working>Checking every list. This takes a few seconds.</Working>}
          {!screening && !screen.isPending && (
            <p className="text-sm text-nw-text-2">
              Screening has not been run for this report yet.
            </p>
          )}
          {screening && (
            <DsMeta>
              Last run {formatDateTime(screening.ranAt)}
              {screening.ranBy ? ` by ${screening.ranBy}` : ''}
            </DsMeta>
          )}
        </DsCardBody>

        {screening && (
          <ul
            aria-label="Lists checked"
            className="divide-y divide-nw-line-soft border-t border-nw-line-soft"
          >
            {screening.lists.map((list) => {
              const listHits = hits.filter((h) => h.listId === list.listId);
              const open = listHits.filter((h) => h.decision === 'open').length;
              const confirmed = listHits.filter((h) => h.decision === 'confirmed').length;
              return (
                <li
                  key={list.listId}
                  className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3"
                >
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="text-sm font-semibold text-nw-ink">{list.name}</p>
                    <p className="text-[13px] text-nw-text-3">
                      {LIST_TYPE_LABELS[list.type]}
                      {list.entries
                        ? ` · Version ${formatDate(list.versionDate)} · ${plural(list.entries, 'entry', 'entries')}`
                        : ' · No entries uploaded'}
                    </p>
                  </div>
                  {list.entries === 0 ? (
                    <DsPill tone="warn">Not checked</DsPill>
                  ) : confirmed ? (
                    <DsPill tone="bad">Match confirmed</DsPill>
                  ) : open ? (
                    <DsPill tone="warn">
                      {plural(open, 'possible match', 'possible matches')}
                    </DsPill>
                  ) : listHits.length ? (
                    <DsPill tone="ok">
                      {listHits.length === 1 ? 'Match ruled out' : 'Matches ruled out'}
                    </DsPill>
                  ) : (
                    <DsPill tone="ok">No match</DsPill>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </DsCard>

      {emptyLists.length > 0 && (
        <Notice
          kind="attention"
          title={
            emptyLists.length === 1
              ? `${emptyLists[0].name} has no entries uploaded.`
              : `${emptyLists.length} lists have no entries uploaded.`
          }
          action={
            <LinkButton onClick={() => pages.openRmcp('lists')}>Open screening lists</LinkButton>
          }
        >
          {emptyLists.length > 1 ? emptyLists.map((l) => l.name).join(', ') + '. ' : ''}A check
          against an empty list proves nothing. Upload the list, then run the screening again.
        </Notice>
      )}

      {hits.map((hit) => (
        <HitCard
          key={hit.id}
          hit={hit}
          subjectName={report.subjectName}
          readOnly={readOnly}
          busy={decide.isPending}
          onDecide={(decision, reason) => void decideHit(hit, decision, reason)}
        />
      ))}
      {confirmDialog}
    </>
  );
}

function HitCard({
  hit,
  subjectName,
  readOnly,
  busy,
  onDecide,
}: {
  hit: ScreeningHit;
  subjectName: string;
  readOnly: boolean;
  busy: boolean;
  onDecide: (decision: HitDecision, reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  const [asked, setAsked] = useState(false);
  const reasonId = 'hit-reason-' + hit.id;
  // Several matches can stand below each other, each with the same buttons.
  const about = hit.concerns ? `${hit.concerns.name} and ${hit.entryName}` : hit.entryName;
  const submit = (decision: HitDecision) => {
    setAsked(true);
    if (reason.trim()) onDecide(decision, reason.trim());
  };

  return (
    <DsCard aria-label={`Possible match: ${hit.entryName}`}>
      <DsCardHead
        title={hit.concerns ? `Possible match: ${hit.concerns.name}` : 'Possible match'}
        actions={
          hit.decision === 'open' ? (
            <DsPill tone="warn">Needs your decision</DsPill>
          ) : hit.decision === 'cleared' ? (
            <DsPill tone="ok">Not the same person</DsPill>
          ) : (
            <DsPill tone={hit.listType === 'sanctions' ? 'bad' : 'warn'}>Confirmed match</DsPill>
          )
        }
      />
      <DsCardBody className="grid gap-4">
        <Facts
          items={[
            ...(hit.concerns
              ? [{ label: 'Concerns', value: `${hit.concerns.name} · ${hit.concerns.role}` }]
              : []),
            { label: 'Name on the list', value: hit.entryName },
            {
              label: 'Compared with',
              value: `${hit.matchedName || subjectName} · ${Math.round(hit.score)}% similar`,
            },
            { label: 'List', value: LIST_TYPE_LABELS[hit.listType] },
            { label: 'Date of birth on the list', value: hit.dob || 'Not given' },
            { label: 'Reference', value: hit.reference || 'Not given' },
            { label: 'Details', value: hit.details || 'Not given' },
          ]}
        />
        {hit.notes.length > 0 && (
          <ul className="grid list-disc gap-1 pl-5 text-[13px] text-nw-text-2">
            {hit.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}

        {hit.decision === 'open' ? (
          readOnly ? (
            <p className="text-[13px] text-nw-text-3">This match is waiting for a decision.</p>
          ) : (
            <>
              <Field
                label={
                  <span>
                    Reason for your decision<span className="sr-only"> on {about}</span>
                  </span>
                }
                hint="For example: the date of birth differs by 14 years."
                htmlFor={reasonId}
                error={asked && !reason.trim() ? 'Give the reason for your decision.' : undefined}
              >
                <Textarea
                  id={reasonId}
                  value={reason}
                  maxLength={1000}
                  onChange={(e) => setReason(e.target.value)}
                />
              </Field>
              <div className="flex flex-wrap items-center gap-2">
                <DsButton
                  disabled={busy}
                  aria-label={`Not the same person: ${about}`}
                  onClick={() => submit('cleared')}
                >
                  Not the same person
                </DsButton>
                <DsButton
                  variant="danger"
                  disabled={busy}
                  aria-label={`Confirmed match: ${about}`}
                  onClick={() => submit('confirmed')}
                >
                  Confirmed match
                </DsButton>
                <DsMeta>Your decision and reason are kept with the report.</DsMeta>
              </div>
            </>
          )
        ) : (
          <>
            <p className="text-sm text-nw-text-2">
              {hit.decision === 'cleared' ? 'Ruled out' : 'Confirmed'}
              {hit.decidedBy ? ` by ${hit.decidedBy}` : ''}
              {hit.decidedAt ? ` on ${formatDateTime(hit.decidedAt)}` : ''}: {hit.reason}
            </p>
            {hit.decision === 'confirmed' && hit.listType === 'pep' && (
              <Notice kind="attention" title="Recorded as a politically exposed person.">
                Enhanced due diligence applies: establish the source of wealth and source of funds,
                and monitor the relationship more closely. The key individual must approve this
                report before it is final.
              </Notice>
            )}
            {!readOnly && (
              <div>
                <LinkButton
                  disabled={busy}
                  aria-label={`Change decision: ${about}`}
                  onClick={() => onDecide('open', '')}
                >
                  Change decision
                </LinkButton>
              </div>
            )}
          </>
        )}
      </DsCardBody>
    </DsCard>
  );
}
