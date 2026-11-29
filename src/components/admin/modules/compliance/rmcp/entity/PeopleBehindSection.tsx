/**
 * The people behind a company or trust: who they are, what they hold, and who
 * the beneficial owners are once the cascade has been applied, with anything
 * that is missing or does not add up.
 */
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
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
  OWNERSHIP_TIER_LABELS,
  RELATED_SUBJECT_SEPARATOR,
  beneficialOwners,
  rolesText,
  type ComplianceEntity,
  type RelatedPerson,
} from '../../../../../../shared/compliance';
import { complianceApi, errorText } from '../../api';
import { plural } from '../../format';
import { useComplianceMutation, useLists, type ComplianceAccess } from '../../hooks';
import type { SubjectRef } from '../../pages';
import { maskIdNumber } from '../report/reportModel';
import { RelatedPersonDialog } from './RelatedPersonDialog';
import { identityState, kindWord } from './entityHelpers';

export function PeopleBehindSection({
  entity,
  access,
  onOpenSubject,
  readOnly = false,
}: {
  entity: ComplianceEntity;
  access: ComplianceAccess;
  onOpenSubject: (ref: SubjectRef) => void;
  /** Show the people without the buttons that change them. */
  readOnly?: boolean;
}) {
  const lists = useLists();
  const { confirm, confirmDialog } = useConfirm();
  const [editing, setEditing] = useState<RelatedPerson | null>(null);
  const [adding, setAdding] = useState(false);
  const remove = useComplianceMutation((personId: string) =>
    complianceApi.removeRelatedPerson(entity.id, personId),
  );
  const screen = useComplianceMutation(async (person: RelatedPerson) => {
    const loaded = (lists.data?.lists ?? []).filter((l) => l.entries > 0);
    let alerts = 0;
    for (const list of loaded) {
      const result = await complianceApi.screenBatch(list.id, [
        {
          id: entity.id + RELATED_SUBJECT_SEPARATOR + person.id,
          name: person.fullName,
          ...(person.dateOfBirth ? { dob: person.dateOfBirth } : {}),
          ...(person.personType === 'natural' && person.idNumber
            ? { idNumber: person.idNumber }
            : {}),
          label: `${person.fullName} (${(rolesText(person, entity.kind) || 'related person').toLowerCase()} of ${entity.name})`,
        },
      ]);
      alerts += result.alerts;
    }
    return { lists: loaded.length, alerts };
  });

  const ownership = beneficialOwners(entity);
  const ownerIds = new Set(ownership.owners.map((o) => o.person.id));
  const canChange = access.canEdit && !readOnly && entity.status !== 'ended';

  const removePerson = async (person: RelatedPerson) => {
    const ok = await confirm({
      title: `Remove ${person.fullName}?`,
      description: `They are taken off this ${kindWord(entity.kind)}'s record. Reports already finalised keep them as they stood.`,
      confirmLabel: 'Remove',
      destructive: true,
    });
    if (!ok) return;
    remove.mutate(person.id, {
      onSuccess: () => toast.success(`${person.fullName} removed`),
      onError: (e) => toast.error(errorText(e)),
    });
  };

  const screenNow = (person: RelatedPerson) =>
    screen.mutate(person, {
      onSuccess: (result) =>
        toast.success(
          result.lists === 0
            ? 'No screening list has entries yet, so nothing was checked'
            : result.alerts
              ? `${plural(result.alerts, 'possible match', 'possible matches')} raised. Decide under Screening lists.`
              : `No new possible match on ${plural(result.lists, 'list')}`,
        ),
      onError: (e) => toast.error(errorText(e)),
    });

  return (
    <>
      <DsCard>
        <DsCardHead
          title="Beneficial owners"
          actions={
            ownership.owners.length ? (
              <DsPill tone={ownership.gaps.length ? 'warn' : 'ok'}>
                {plural(ownership.owners.length, 'beneficial owner')}
              </DsPill>
            ) : (
              <DsPill tone="bad">None identified</DsPill>
            )
          }
        />
        <DsCardBody className="grid gap-3">
          <p className="text-sm text-nw-ink">{OWNERSHIP_TIER_LABELS[ownership.tier]}</p>
          {ownership.owners.length > 0 && (
            <ul aria-label="Beneficial owners" className="grid gap-1.5">
              {ownership.owners.map((owner) => (
                <li key={owner.person.id} className="text-sm text-nw-text-2">
                  <b className="font-semibold text-nw-ink">{owner.person.fullName}</b>:{' '}
                  {owner.basis}
                </li>
              ))}
            </ul>
          )}
          <DsMeta>
            {entity.kind === 'trust'
              ? 'For a trust, the founder, every trustee, every named beneficiary and anyone else with control are all beneficial owners.'
              : 'Worked out by elimination (PCC 59): natural persons holding 5% or more; if there are none, those who exercise control another way; if there are none, the senior managing official.'}{' '}
            It is worked out from what is recorded here. Nothing is checked against{' '}
            {entity.kind === 'trust'
              ? 'the Master’s Office'
              : 'the CIPC beneficial ownership register'}
            .
          </DsMeta>
        </DsCardBody>
      </DsCard>

      {ownership.gaps.length > 0 && (
        <Notice
          kind="attention"
          title={
            ownership.gaps.length === 1
              ? 'One thing is missing or does not add up.'
              : `${ownership.gaps.length} things are missing or do not add up.`
          }
        >
          <ul className="grid list-disc gap-1 pl-5">
            {ownership.gaps.map((gap) => (
              <li key={gap}>{gap}</li>
            ))}
          </ul>
        </Notice>
      )}

      <DsCard>
        <DsCardHead
          title="People behind it"
          actions={
            canChange && (
              <DsButton size="sm" variant="primary" onClick={() => setAdding(true)}>
                <Plus className="size-4" aria-hidden="true" />
                Add a person
              </DsButton>
            )
          }
        />
        {entity.relatedPersons.length === 0 ? (
          <DsCardBody>
            <p className="text-sm text-nw-text-2">
              Nobody is recorded yet.{' '}
              {entity.kind === 'trust'
                ? 'Add the founder, every trustee, the named beneficiaries, anyone else with control, and the person who acts for the trust.'
                : 'Add the directors, the shareholders or members with what each holds, anyone who controls it another way, and the person who acts for the company.'}
            </p>
          </DsCardBody>
        ) : (
          <ul aria-label="People behind it" className="m-0 list-none p-0">
            {entity.relatedPersons.map((person) => {
              const identity = identityState(person);
              return (
                <li
                  key={person.id}
                  className="flex flex-wrap items-start gap-x-4 gap-y-2 border-t border-nw-line-soft px-5 py-3 first:border-t-0"
                >
                  <div className="min-w-0 flex-1 basis-64">
                    <p className="break-words text-sm font-semibold text-nw-ink">
                      {person.fullName}
                    </p>
                    <p className="text-[13px] text-nw-text-3">
                      {[
                        rolesText(person, entity.kind),
                        person.percentage !== null &&
                          `${person.percentage}%${person.holding ? ` ${person.holding === 'indirect' ? 'indirectly' : 'directly'}` : ''}`,
                        person.personType !== 'natural' && `A ${person.personType}`,
                        person.idNumber &&
                          (person.personType === 'natural'
                            ? `ID ${maskIdNumber(person.idNumber)}`
                            : `Reg ${person.idNumber}`),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {ownerIds.has(person.id) && <DsPill tone="brand">Beneficial owner</DsPill>}
                      <DsPill tone={identity.tone}>{identity.label}</DsPill>
                      {person.pep && <DsPill tone="warn">Politically exposed</DsPill>}
                      {person.linkedId && (
                        <DsPill tone="info">
                          {person.linkedKind === 'staff' ? 'Staff member' : 'Client'}
                        </DsPill>
                      )}
                    </div>
                    {identity.detail && (
                      <DsMeta className="mt-1 block break-words">{identity.detail}</DsMeta>
                    )}
                    {person.pep && person.pepCategory && (
                      <DsMeta className="block break-words">{person.pepCategory}</DsMeta>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {person.linkedId && person.linkedKind ? (
                      <DsButton
                        size="sm"
                        variant="ghost"
                        className="min-h-[44px] sm:min-h-0"
                        aria-label={`Open the record of ${person.fullName}`}
                        onClick={() =>
                          onOpenSubject({
                            kind: person.linkedKind || 'individual',
                            id: person.linkedId,
                          })
                        }
                      >
                        Open their record
                      </DsButton>
                    ) : (
                      access.canEdit && (
                        <DsButton
                          size="sm"
                          variant="ghost"
                          className="min-h-[44px] sm:min-h-0"
                          disabled={screen.isPending || lists.isLoading}
                          aria-label={`Screen ${person.fullName} now`}
                          onClick={() => screenNow(person)}
                        >
                          Screen now
                        </DsButton>
                      )
                    )}
                    {canChange && (
                      <>
                        <DsButton
                          size="sm"
                          variant="ghost"
                          className="min-h-[44px] sm:min-h-0"
                          aria-label={`Change ${person.fullName}`}
                          onClick={() => setEditing(person)}
                        >
                          Change
                        </DsButton>
                        <DsButton
                          size="sm"
                          variant="ghost"
                          className="min-h-[44px] sm:min-h-0"
                          disabled={remove.isPending}
                          aria-label={`Remove ${person.fullName}`}
                          onClick={() => void removePerson(person)}
                        >
                          Remove
                        </DsButton>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <DsCardBody>
          <DsMeta>
            “Screen now” checks one person against every loaded list and raises a possible match
            under Screening lists. A risk report screens the {kindWord(entity.kind)} and everyone
            here in one run.
          </DsMeta>
        </DsCardBody>
      </DsCard>

      <RelatedPersonDialog
        entity={entity}
        person={editing}
        open={adding || editing !== null}
        onClose={() => {
          setAdding(false);
          setEditing(null);
        }}
      />
      {confirmDialog}
    </>
  );
}
