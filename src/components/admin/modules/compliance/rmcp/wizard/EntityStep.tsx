/**
 * Step 2 for a company or a trust: the entity and the people behind it.
 *
 * A person reads the registration document and confirms the details recorded
 * for the entity. Nothing here is checked against CIPC or the Master's Office:
 * neither is connected. The step then shows who is behind the entity, who the
 * beneficial owners are, and whether each one's identity has been verified.
 */
import { useState } from 'react';
import { Input } from '../../../../../ui/input';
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
  REGISTRATION_DOCUMENTS,
  actingPersons,
  beneficialOwners,
  entityCheckOf,
  identityAccounted,
  registrationLabel,
  type EntityCheck,
  type RelationshipDetails,
} from '../../../../../../shared/compliance';
import { formatDateTime, today } from '../../format';
import { Facts, Field } from '../../parts';
import { PeopleBehindSection } from '../entity/PeopleBehindSection';
import { kindWord } from '../entity/entityHelpers';
import { RelationshipCard } from './RelationshipCard';
import { LinkButton, NativeSelect, type StepProps } from './shared';

const OTHER = 'Other';

type CheckPatch = Partial<
  Pick<EntityCheck, 'confirmed' | 'documentType' | 'documentSeenOn' | 'notes'>
>;

export function EntityStep({
  report,
  framework,
  person,
  entity,
  pages,
  access,
  readOnly,
  onChange,
  onRelationship,
}: StepProps & {
  /** `now` saves at once: used when the person confirms or withdraws the check. */
  onChange: (patch: CheckPatch, now?: boolean) => void;
  onRelationship: (patch: Partial<RelationshipDetails>) => void;
}) {
  const check = entityCheckOf(report);
  const kind = report.subjectKind === 'trust' ? 'trust' : 'company';
  const documents = REGISTRATION_DOCUMENTS[kind];
  const known = documents.includes(check.documentType);
  const [other, setOther] = useState(Boolean(check.documentType) && !known);

  // Changing what was checked withdraws the confirmation: it has to be given again.
  const change = (patch: CheckPatch) =>
    onChange(check.confirmed ? { ...patch, confirmed: false } : patch);

  const missing = !entity
    ? 'The record could not be found.'
    : !check.documentType.trim()
      ? 'Say which document you looked at.'
      : !check.documentSeenOn
        ? 'Give the date you saw it.'
        : '';

  const ownership = entity ? beneficialOwners(entity) : null;
  const open = ownership?.owners.filter((o) => !identityAccounted(o.person)) ?? [];
  const acting = entity ? actingPersons(entity) : [];

  return (
    <>
      <RelationshipCard
        report={report}
        framework={framework}
        person={person}
        entity={entity}
        readOnly={readOnly}
        onChange={onRelationship}
      />

      <Notice title="The details are confirmed by a person.">
        You read the registration document and confirm what is recorded here. There is no connection
        to {kind === 'trust' ? 'the Master’s Office' : 'CIPC'}, so nothing on this page is checked
        against {kind === 'trust' ? 'the Master’s records' : 'the companies register'}.
      </Notice>

      {!entity ? (
        <Notice
          kind="error"
          title={`The ${kindWord(kind)} record for ${report.subjectName} could not be found.`}
        >
          It may have been removed. This report cannot be finalised without it.
        </Notice>
      ) : (
        <>
          <DsCard>
            <DsCardHead
              title={kind === 'trust' ? 'The trust' : 'The company'}
              actions={
                <>
                  {check.confirmed ? (
                    <DsPill tone="ok">Confirmed</DsPill>
                  ) : (
                    <DsPill tone="warn">Not confirmed</DsPill>
                  )}
                  <LinkButton onClick={() => pages.openSubject({ kind, id: entity.id })}>
                    Open its record
                  </LinkButton>
                </>
              }
            />
            <DsCardBody className="grid gap-5">
              <Facts
                items={[
                  {
                    label: kind === 'trust' ? 'Name of the trust' : 'Registered name',
                    value: entity.name,
                  },
                  ...(kind === 'company'
                    ? [{ label: 'Trading name', value: entity.tradingName }]
                    : []),
                  { label: registrationLabel(kind), value: entity.registrationNumber },
                  {
                    label: kind === 'trust' ? 'Type of trust' : 'Type of entity',
                    value: entity.entityType,
                  },
                  {
                    label: kind === 'trust' ? 'Country' : 'Country of incorporation',
                    value: entity.country,
                  },
                  {
                    label: kind === 'trust' ? 'Address' : 'Registered address',
                    value: entity.registeredAddress,
                  },
                  {
                    label: kind === 'trust' ? 'Purpose of the trust' : 'Nature of the business',
                    value: entity.business,
                  },
                  { label: 'Tax number', value: entity.taxNumber },
                ]}
              />
              <DsMeta>
                Something wrong or missing? Change it on the record, under Details, then come back.
                The record is saved separately from this report.
              </DsMeta>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Document you looked at" htmlFor="entity-document">
                  <NativeSelect
                    id="entity-document"
                    disabled={readOnly}
                    value={other ? OTHER : known ? check.documentType : ''}
                    onChange={(e) => {
                      const value = e.target.value;
                      setOther(value === OTHER);
                      change({ documentType: value === OTHER ? '' : value });
                    }}
                  >
                    <option value="">Choose a document</option>
                    {documents.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                    <option value={OTHER}>Another document</option>
                  </NativeSelect>
                </Field>
                {other && (
                  <Field label="Which document" htmlFor="entity-document-other">
                    <Input
                      id="entity-document-other"
                      value={check.documentType}
                      disabled={readOnly}
                      maxLength={200}
                      onChange={(e) => change({ documentType: e.target.value })}
                    />
                  </Field>
                )}
                <Field label="Date you saw it" htmlFor="entity-document-date">
                  <Input
                    id="entity-document-date"
                    type="date"
                    value={check.documentSeenOn}
                    max={today()}
                    disabled={readOnly}
                    onChange={(e) => change({ documentSeenOn: e.target.value })}
                  />
                </Field>
                <Field label="Notes" htmlFor="entity-notes" className="sm:col-span-2">
                  <Textarea
                    id="entity-notes"
                    rows={2}
                    value={check.notes}
                    disabled={readOnly}
                    maxLength={1000}
                    placeholder="Anything a reviewer should know about how the details were checked"
                    onChange={(e) => onChange({ notes: e.target.value })}
                  />
                </Field>
              </div>

              <div className="flex flex-wrap items-center gap-3 border-t border-nw-line-soft pt-4">
                {check.confirmed ? (
                  <>
                    <p className="min-w-0 flex-1 text-sm text-nw-text-2">
                      Confirmed against the document
                      {check.confirmedBy ? ` by ${check.confirmedBy}` : ''}
                      {check.confirmedAt ? ` on ${formatDateTime(check.confirmedAt)}` : ''}.
                    </p>
                    {!readOnly && (
                      <LinkButton onClick={() => onChange({ confirmed: false }, true)}>
                        Undo the confirmation
                      </LinkButton>
                    )}
                  </>
                ) : (
                  <>
                    <p className="min-w-0 flex-1 text-[13px] text-nw-text-3">
                      {missing ||
                        'Confirm only when the details above match the document. Your name and the time are recorded with the report.'}
                    </p>
                    <DsButton
                      variant="primary"
                      disabled={readOnly || Boolean(missing)}
                      onClick={() => onChange({ confirmed: true }, true)}
                    >
                      Confirm the details match the document
                    </DsButton>
                  </>
                )}
              </div>
            </DsCardBody>
          </DsCard>

          {(open.length > 0 ||
            acting.length === 0 ||
            acting.some((p) => !identityAccounted(p))) && (
            <Notice kind="attention" title="Identities still to deal with">
              <ul className="grid list-disc gap-1 pl-5">
                {open.map((o) => (
                  <li key={o.person.id}>
                    Beneficial owner {o.person.fullName}: verify their identity, or record why not.
                  </li>
                ))}
                {acting.length === 0 && (
                  <li>
                    Nobody is recorded as acting on behalf of the {kindWord(kind)}. Add the person
                    and establish their authority.
                  </li>
                )}
                {acting
                  .filter((p) => !identityAccounted(p))
                  .map((p) => (
                    <li key={p.id}>
                      {p.fullName}, who acts on behalf: verify their identity, or record why not.
                    </li>
                  ))}
              </ul>
            </Notice>
          )}

          <PeopleBehindSection
            entity={entity}
            access={access}
            readOnly={readOnly}
            onOpenSubject={pages.openSubject}
          />
        </>
      )}
    </>
  );
}
