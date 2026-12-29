/**
 * Step 5: everything the report found, the rating it gives, what that rating
 * requires, and whatever still stands between the draft and sign-off.
 */
import { Textarea } from '../../../../../ui/textarea';
import {
  DsButton,
  DsCard,
  DsCardBody,
  DsCardHead,
  DsMeta,
  DsPill,
  Notice,
} from '../../../../layout/page';
import {
  NEED_LABELS,
  RISK_BANDS,
  RISK_BAND_LABELS,
  asksRelationship,
  beneficialOwners,
  currentRating,
  entityCheckOf,
  identityAccounted,
  isEntityKind,
  identityVerified,
  isRaise,
  mediaOutcome,
  needsSourceOfWealth,
  nextReviewDate,
  pepCategoryOf,
  ratingFloors,
  relationshipOf,
  requirementsForBand,
  scoreAnswers,
  type RiskBand,
  type RmcpSettings,
} from '../../../../../../shared/compliance';
import { midSentence } from '../../../../../../shared/formatting/format';
import { formatDate, plural, today } from '../../format';
import { BandPill, Facts, Field } from '../../parts';
import { blockerStep } from '../reportHelpers';
import { FactorBreakdown, ScaleBar } from './ScorePanel';
import { CheckRow, NativeSelect, SummaryRow, type StepProps } from './shared';

export function ReviewStep({
  report,
  framework,
  entity,
  access,
  readOnly,
  goTo,
  settings,
  blockers,
  confirmed,
  onConfirmed,
  onManualBand,
  onNote,
}: StepProps & {
  settings: RmcpSettings;
  blockers: string[];
  confirmed: boolean;
  onConfirmed: (confirmed: boolean) => void;
  onManualBand: (band: '' | RiskBand) => void;
  onNote: (note: string) => void;
}) {
  const score = scoreAnswers(framework, report.answers);
  const rating = currentRating(report, framework, entity);
  const calculated = currentRating({ ...report, manualBand: '' }, framework, entity).band;
  const rule = framework.bandRules[rating.band];
  const requirements = requirementsForBand(framework, rating.band);
  const pep = Boolean(pepCategoryOf(report, framework, entity));
  const forEntity = isEntityKind(report.subjectKind);
  const entityCheck = entityCheckOf(report);
  const ownership = entity ? beneficialOwners(entity) : null;
  const ownersOpen = ownership?.owners.filter((o) => !identityAccounted(o.person)).length ?? 0;
  const entityReady = Boolean(
    entityCheck.confirmed && ownership && ownership.owners.length > 0 && ownersOpen === 0,
  );
  const needsApproval = rating.band === 'high' || pep;
  const mayRaise = access.canApprove || settings.advisersMayRaise;
  const raises = RISK_BANDS.filter((band) => isRaise(calculated, band));

  const identity = report.identity;
  const relationship = relationshipOf(report);
  const wealthNeeded = needsSourceOfWealth(rating.band, pep);
  const relationshipMissing = [
    relationship.purpose.trim() ? '' : 'purpose',
    relationship.sourceOfFunds.trim() ? '' : 'source of funds',
    wealthNeeded && !relationship.sourceOfWealth.trim() ? 'source of wealth' : '',
  ].filter(Boolean);
  const screening = report.screening;
  const hits = screening?.hits ?? [];
  const openHits = hits.filter((h) => h.decision === 'open').length;
  const cleared = hits.filter((h) => h.decision === 'cleared').length;
  const matched = hits.filter((h) => h.decision === 'confirmed').length;
  const listsChecked = (screening?.lists ?? []).filter((l) => l.entries > 0).length;
  const emptyLists = (screening?.lists ?? []).filter((l) => l.entries === 0).length;
  const media = report.adverseMedia;
  const relevantMedia = media.findings.filter((f) => f.decision === 'relevant').length;
  const [floor] = ratingFloors(report, framework, entity);
  const raisedBy =
    floor?.kind === 'media'
      ? 'a relevant adverse media result'
      : floor?.kind === 'exposed'
        ? 'a politically exposed person'
        : `an answer that the RMCP ${floor?.band === 'high' ? 'always rates High' : 'rates at least Medium'}`;
  const mediaWaiting = media.findings.filter(
    (f) => f.aiView !== 'not_adverse' && !f.decision,
  ).length;

  const edit = (step: number, what: string) => (
    <DsButton size="sm" variant="ghost" aria-label={`Edit ${what}`} onClick={() => goTo(step)}>
      Edit
    </DsButton>
  );

  return (
    <>
      <DsCard>
        <DsCardHead title="Results" />
        <div className="divide-y divide-nw-line-soft">
          <SummaryRow
            title="Risk questions"
            detail={`${score.answered} of ${score.questions} answered · score ${rating.score} of 100${
              score.alwaysHigh.length
                ? ` · always High: ${score.alwaysHigh.map(midSentence).join('; ')}`
                : ''
            }`}
            state={
              score.answered < score.questions ? (
                <DsPill tone="warn">Incomplete</DsPill>
              ) : (
                <BandPill band={score.band} />
              )
            }
            action={edit(0, 'risk questions')}
          />
          {forEntity && (
            <SummaryRow
              title="Entity and people behind it"
              detail={
                !entity
                  ? 'The company or trust record could not be found.'
                  : [
                      entityCheck.confirmed
                        ? `Details confirmed against ${entityCheck.documentType} by ${entityCheck.confirmedBy || 'a person'}`
                        : 'Details not yet confirmed against the registration document',
                      ownership?.owners.length
                        ? `${ownership.owners.length} beneficial ${ownership.owners.length === 1 ? 'owner' : 'owners'}${ownersOpen ? `, ${ownersOpen} with identity still open` : ', identities verified or explained'}`
                        : 'no beneficial owner identified',
                    ].join(' · ')
              }
              state={
                entityReady ? (
                  <DsPill tone="ok">Complete</DsPill>
                ) : (
                  <DsPill tone="warn">Incomplete</DsPill>
                )
              }
              action={edit(1, 'the entity and the people behind it')}
            />
          )}
          {!forEntity && (
            <SummaryRow
              title="Identity"
              detail={
                identityVerified(identity)
                  ? `${identity.documentSeen} checked by ${identity.verifiedBy || 'a person'}: photo compared, names match`
                  : 'A person has not yet confirmed the document, the photo and the names.'
              }
              state={
                identityVerified(identity) ? (
                  <DsPill tone="ok">Verified</DsPill>
                ) : (
                  <DsPill tone="warn">Not verified</DsPill>
                )
              }
              action={edit(1, 'identity')}
            />
          )}
          {asksRelationship(report.subjectKind) && (
            <SummaryRow
              title="Purpose and source of funds"
              detail={
                relationshipMissing.length
                  ? `Still to record: ${relationshipMissing.join(', ')}.`
                  : [
                      relationship.purpose,
                      `funds: ${relationship.sourceOfFunds}`,
                      relationship.sourceOfWealth ? `wealth: ${relationship.sourceOfWealth}` : '',
                      relationship.expectedPayments,
                      relationship.expectedValue,
                    ]
                      .filter(Boolean)
                      .join(' · ')
              }
              state={
                relationshipMissing.length ? (
                  <DsPill tone="warn">Incomplete</DsPill>
                ) : (
                  <DsPill tone="ok">Recorded</DsPill>
                )
              }
              action={edit(1, 'purpose and source of funds')}
            />
          )}
          <SummaryRow
            title="Screening"
            detail={
              !screening
                ? 'Not run yet.'
                : !listsChecked
                  ? 'No list had any entries, so nothing was checked.'
                  : [
                      `Checked against ${plural(listsChecked, 'list')}`,
                      emptyLists ? `${plural(emptyLists, 'list')} had no entries` : '',
                      matched ? `${plural(matched, 'match', 'matches')} confirmed` : '',
                      pep ? 'politically exposed person confirmed' : '',
                      openHits
                        ? `${plural(openHits, 'possible match', 'possible matches')} waiting`
                        : '',
                      cleared
                        ? `${plural(cleared, 'possible match', 'possible matches')} ruled out`
                        : '',
                      !hits.length ? 'no match' : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')
            }
            state={
              !screening ? (
                <DsPill tone="warn">Not run</DsPill>
              ) : openHits ? (
                <DsPill tone="warn">Needs a decision</DsPill>
              ) : pep ? (
                <DsPill tone="warn">PEP</DsPill>
              ) : matched ? (
                <DsPill tone="bad">Match confirmed</DsPill>
              ) : !listsChecked ? (
                <DsPill tone="warn">Not checked</DsPill>
              ) : (
                <DsPill tone="ok">Clear</DsPill>
              )
            }
            action={edit(2, 'screening')}
          />
          <SummaryRow
            title="Adverse media"
            detail={
              media.status === 'not_run'
                ? 'Not run yet.'
                : media.status === 'skipped'
                  ? `Skipped: ${media.skipReason}`
                  : media.status === 'unavailable'
                    ? 'The check could not run. Nothing was searched.'
                    : relevantMedia
                      ? `${plural(relevantMedia, 'result')} marked relevant`
                      : mediaWaiting
                        ? `${plural(mediaWaiting, 'result')} waiting for a decision`
                        : media.skipReason || 'Nothing adverse found.'
            }
            state={
              media.status === 'done' ? (
                relevantMedia ? (
                  <DsPill tone="bad">Relevant result</DsPill>
                ) : mediaWaiting ? (
                  <DsPill tone="warn">Needs a decision</DsPill>
                ) : mediaOutcome(media) === 'not_said' ? (
                  <DsPill>Searched by hand</DsPill>
                ) : (
                  <DsPill tone="ok">Clear</DsPill>
                )
              ) : media.status === 'skipped' ? (
                <DsPill>Skipped</DsPill>
              ) : (
                <DsPill tone="warn">
                  {media.status === 'unavailable' ? 'Could not run' : 'Not run'}
                </DsPill>
              )
            }
            action={edit(3, 'adverse media')}
          />
        </div>
      </DsCard>

      <DsCard>
        <DsCardHead title="Score" actions={<BandPill band={rating.scoreBand} />} />
        <DsCardBody className="grid gap-4">
          <p className="flex items-baseline gap-1.5">
            <span className="text-2xl font-semibold tabular-nums text-nw-ink">{rating.score}</span>
            <DsMeta>of 100</DsMeta>
          </p>
          <ScaleBar framework={framework} score={rating.score} />
          <FactorBreakdown factors={score.factors} />
        </DsCardBody>
      </DsCard>

      <DsCard>
        <DsCardHead title="Rating and what it requires" actions={<BandPill band={rating.band} />} />
        <DsCardBody className="grid gap-5">
          <p className="text-sm text-nw-text-2">
            The calculated rating is{' '}
            <span className="font-semibold text-nw-ink">{RISK_BAND_LABELS[calculated]}</span>
            {calculated !== rating.scoreBand
              ? `. The score alone gives ${RISK_BAND_LABELS[rating.scoreBand]}, and ${raisedBy} raises it.`
              : '.'}
          </p>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Final rating"
              hint={
                mayRaise
                  ? 'You can raise a rating. Only the key individual can lower one, when approving the report.'
                  : 'Your RMCP does not let advisers change a rating. Ask the key individual.'
              }
              htmlFor="review-band"
            >
              <NativeSelect
                id="review-band"
                value={report.manualBand}
                disabled={readOnly || !mayRaise || raises.length === 0}
                onChange={(e) => onManualBand(e.target.value as '' | RiskBand)}
              >
                <option value="">
                  Keep the calculated rating ({RISK_BAND_LABELS[calculated]})
                </option>
                {raises.map((band) => (
                  <option key={band} value={band}>
                    Raise to {RISK_BAND_LABELS[band]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field
              label={report.manualBand ? 'Reason for changing the rating' : 'Note'}
              hint={
                report.manualBand
                  ? 'Required when the rating is changed by hand.'
                  : 'Anything a reviewer should know about this rating.'
              }
              htmlFor="review-note"
              error={
                report.manualBand && !report.note.trim()
                  ? 'Give a reason for changing the rating.'
                  : undefined
              }
            >
              <Textarea
                id="review-note"
                value={report.note}
                disabled={readOnly}
                maxLength={4000}
                onChange={(e) => onNote(e.target.value)}
              />
            </Field>
          </div>

          <Facts
            items={[
              { label: 'Due diligence', value: rule.dueDiligence },
              {
                label: 'Next review',
                value: `${formatDate(nextReviewDate(framework, rating.band, today()))} (${plural(rule.reviewMonths, 'month')} after sign-off)`,
              },
              { label: 'Signed off by', value: rule.approver },
            ]}
            className="sm:grid-cols-3"
          />
          {rule.note && <DsMeta>{rule.note}</DsMeta>}

          <div>
            <p className="mb-2 text-sm font-medium text-nw-ink">
              What a {RISK_BAND_LABELS[rating.band]} rating requires
            </p>
            <ul className="divide-y divide-nw-line-soft rounded-md border border-nw-line">
              {requirements.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                  <span className="min-w-0 flex-1 basis-52 text-sm text-nw-ink">{r.name}</span>
                  <DsMeta>{r.basis}</DsMeta>
                  <DsPill tone={r.need === 'required' ? 'brand' : 'neutral'}>
                    {NEED_LABELS[r.need]}
                  </DsPill>
                </li>
              ))}
            </ul>
            <DsMeta className="mt-2 block">
              Each item is tracked on the {forEntity ? report.subjectKind : 'person'}’s compliance
              record. The finished report keeps a copy of the list as it stands when you finalise.
            </DsMeta>
          </div>
        </DsCardBody>
      </DsCard>

      {needsApproval && (
        <Notice kind="attention" title="This report goes to the key individual for approval.">
          {pep && rating.band !== 'high'
            ? 'A politically exposed person is confirmed.'
            : 'It is rated High.'}{' '}
          It is not final, and the rating does not take effect, until the key individual approves
          it.
        </Notice>
      )}

      <DsCard>
        <DsCardHead
          title="Before you finalise"
          actions={
            blockers.length ? (
              <DsPill tone="warn">{plural(blockers.length, 'thing')} to fix</DsPill>
            ) : (
              <DsPill tone="ok">Ready</DsPill>
            )
          }
        />
        {blockers.length > 0 ? (
          <ul className="divide-y divide-nw-line-soft">
            {blockers.map((blocker) => {
              const step = blockerStep(blocker);
              return (
                <li key={blocker} className="flex flex-wrap items-center gap-3 px-5 py-3">
                  <span className="min-w-0 flex-1 basis-56 text-sm text-nw-ink">{blocker}</span>
                  {step < 4 && (
                    <DsButton size="sm" onClick={() => goTo(step)}>
                      Go to step {step + 1}
                    </DsButton>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <DsCardBody>
            <CheckRow checked={confirmed} disabled={readOnly} onChange={onConfirmed}>
              I have checked these results and I am satisfied that this report reflects what we know
              about {report.subjectName}.
            </CheckRow>
          </DsCardBody>
        )}
      </DsCard>
    </>
  );
}
