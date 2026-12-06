/**
 * Step 2: identity. A person looks at the document and records what they saw.
 * Nothing here is checked against Home Affairs: that link is not connected.
 * A client report also asks, first, why the relationship exists and where the
 * money comes from.
 */
import { useState } from 'react';
import { Link } from 'react-router';
import { ExternalLink } from 'lucide-react';
import { Input } from '../../../../../ui/input';
import { Textarea } from '../../../../../ui/textarea';
import {
  DsButton,
  DsCard,
  DsCardBody,
  DsCardHead,
  DsMeta,
  DsPill,
  DsSegmented,
  Notice,
} from '../../../../layout/page';
import {
  asksRelationship,
  checkSaIdNumber,
  identityVerified,
  type IdentityCheck,
  type RelationshipDetails,
} from '../../../../../../shared/compliance';
import { formatDate, formatDateTime } from '../../format';
import { Facts, Field } from '../../parts';
import { recordHref } from '../reportHelpers';
import { RelationshipCard } from './RelationshipCard';
import { CheckRow, LinkButton, NativeSelect, type StepProps } from './shared';

const DOCUMENTS = ['Smart ID card', 'Green ID book', 'Passport', 'Driver’s licence'] as const;
const OTHER = 'Other';

const PROOFS = [
  'Municipal account',
  'Bank statement',
  'Lease or rental agreement',
  'Retail or telephone account',
  'Other document',
] as const;
const ON_FILE = ', on file';
const NOT_ON_FILE = ', not on file yet';

/** "Municipal account, on file" → its two halves. */
function parseProof(value: string): { type: string; onFile: boolean } {
  if (value.endsWith(ON_FILE)) return { type: value.slice(0, -ON_FILE.length), onFile: true };
  if (value.endsWith(NOT_ON_FILE)) {
    return { type: value.slice(0, -NOT_ON_FILE.length), onFile: false };
  }
  return { type: value, onFile: false };
}

/** What a well-formed South African ID number says about its holder. */
function readSaId(idNumber: string) {
  const digits = idNumber.replace(/\s/g, '');
  const check = checkSaIdNumber(digits);
  return {
    ...check,
    gender: check.valid ? (Number(digits.slice(6, 10)) >= 5000 ? 'male' : 'female') : '',
  };
}

export function IdentityStep({
  report,
  framework,
  person,
  readOnly,
  onChange,
  onRelationship,
}: StepProps & {
  /** `now` saves at once: used when the person confirms or withdraws the check. */
  onChange: (patch: Partial<IdentityCheck>, now?: boolean) => void;
  onRelationship: (patch: Partial<RelationshipDetails>) => void;
}) {
  const identity = report.identity;
  const verified = identityVerified(identity);
  const knownDocument = (DOCUMENTS as readonly string[]).includes(identity.documentSeen);
  const [otherDocument, setOtherDocument] = useState(
    Boolean(identity.documentSeen) && !knownDocument,
  );
  const saId =
    identity.idType === 'sa-id' && identity.idNumber ? readSaId(identity.idNumber) : null;
  const proof = parseProof(identity.proofOfAddress);
  const isStaff = report.subjectKind === 'staff';

  // Changing what was checked withdraws the confirmation: it has to be given again.
  const change = (patch: Partial<IdentityCheck>) =>
    onChange(identity.method === 'manual' ? { ...patch, method: '' } : patch);

  const missing = !identity.idNumber.trim()
    ? 'Enter the ID or passport number.'
    : !identity.documentSeen.trim()
      ? 'Say which document you looked at.'
      : !identity.photoCompared || !identity.namesMatch
        ? 'Tick both checks once you have done them.'
        : '';

  const profileDob = person?.dateOfBirth ?? '';

  return (
    <>
      {asksRelationship(report.subjectKind) && (
        <RelationshipCard
          report={report}
          framework={framework}
          person={person}
          readOnly={readOnly}
          onChange={onRelationship}
        />
      )}

      <Notice title="Identity is verified by a person.">
        You look at the original document and record what you saw. A Home Affairs photo check is not
        connected yet, so nothing on this page is checked against the population register.
      </Notice>

      <DsCard>
        <DsCardHead
          title="Details on the profile"
          actions={
            person && (
              <Link
                to={recordHref(report.subjectKind, report.subjectId)}
                className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-nw-violet underline underline-offset-2 sm:min-h-0"
              >
                Open the {isStaff ? 'staff' : 'client'} record
                <ExternalLink className="size-3.5" aria-hidden="true" />
              </Link>
            )
          }
        />
        <DsCardBody>
          {person ? (
            <Facts
              items={[
                { label: 'Name', value: person.name },
                {
                  label:
                    person.idNumber || !person.passportNumber ? 'ID number' : 'Passport number',
                  value: person.idNumber || person.passportNumber,
                },
                { label: 'Date of birth', value: profileDob ? formatDate(profileDob) : '' },
                { label: 'Nationality', value: person.nationality },
                { label: 'Address', value: person.address },
              ]}
            />
          ) : (
            <p className="text-sm text-nw-text-2">
              The profile for {report.subjectName} could not be found. It may have been removed.
              Enter the details from the document below.
            </p>
          )}
          {person && isStaff && (
            <p className="mt-3 text-[13px] text-nw-text-3">
              {!person.idNumber && !person.passportNumber
                ? 'The staff record has no identity details yet. Enter them from the document below. They can also be saved on the person’s Personnel record, so the next report starts with them. '
                : ''}
              Staff records hold no address, so the address is typed in below.
            </p>
          )}
        </DsCardBody>
      </DsCard>

      <DsCard>
        <DsCardHead
          title="The identity document"
          actions={
            verified ? (
              <DsPill tone="ok">Verified</DsPill>
            ) : (
              <DsPill tone="warn">Not verified</DsPill>
            )
          }
        />
        <DsCardBody className="grid gap-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <span className="text-sm font-medium text-nw-ink">Type of number</span>
              <DsSegmented
                label="Type of identity number"
                value={identity.idType}
                options={[
                  { value: 'sa-id', label: 'South African ID' },
                  { value: 'passport', label: 'Passport' },
                ]}
                onChange={(idType) => !readOnly && change({ idType })}
              />
            </div>
            <Field
              label={identity.idType === 'sa-id' ? 'South African ID number' : 'Passport number'}
              htmlFor="identity-number"
            >
              <Input
                id="identity-number"
                value={identity.idNumber}
                disabled={readOnly}
                maxLength={40}
                inputMode={identity.idType === 'sa-id' ? 'numeric' : 'text'}
                onChange={(e) => change({ idNumber: e.target.value })}
              />
            </Field>
          </div>

          {saId && (
            <div
              role="status"
              className="grid gap-1 rounded-md border border-nw-line px-3 py-2.5 text-sm"
            >
              {saId.valid ? (
                <>
                  <p className="flex flex-wrap items-center gap-2">
                    <DsPill tone="ok">Well-formed ID number</DsPill>
                    <span className="text-nw-text-2">
                      It encodes a date of birth of {formatDate(saId.dob)} and the holder as{' '}
                      {saId.gender}.
                    </span>
                  </p>
                  {profileDob && (
                    <p className={saId.dob === profileDob ? 'text-nw-text-3' : 'text-red-700'}>
                      {saId.dob === profileDob
                        ? 'The date of birth matches the profile.'
                        : `The profile gives a different date of birth: ${formatDate(profileDob)}. Find out which is right before you continue.`}
                    </p>
                  )}
                </>
              ) : (
                <p className="flex flex-wrap items-center gap-2">
                  <DsPill tone="bad">Not a valid ID number</DsPill>
                  <span className="text-nw-text-2">
                    A South African ID number has 13 digits, starts with a real date of birth and
                    ends in a check digit. Check it against the document.
                  </span>
                </p>
              )}
              <DsMeta>
                This shows the number is well formed. It does not show that Home Affairs issued it.
              </DsMeta>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Document you looked at" htmlFor="identity-document">
              <NativeSelect
                id="identity-document"
                disabled={readOnly}
                value={otherDocument ? OTHER : knownDocument ? identity.documentSeen : ''}
                onChange={(e) => {
                  const value = e.target.value;
                  setOtherDocument(value === OTHER);
                  change({ documentSeen: value === OTHER ? '' : value });
                }}
              >
                <option value="">Choose a document</option>
                {DOCUMENTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
                <option value={OTHER}>Another document</option>
              </NativeSelect>
            </Field>
            {otherDocument && (
              <Field label="Which document" htmlFor="identity-document-other">
                <Input
                  id="identity-document-other"
                  value={identity.documentSeen}
                  disabled={readOnly}
                  maxLength={200}
                  placeholder="For example: refugee permit"
                  onChange={(e) => change({ documentSeen: e.target.value })}
                />
              </Field>
            )}
          </div>

          <div className="grid gap-2">
            <CheckRow
              checked={identity.photoCompared}
              disabled={readOnly}
              onChange={(photoCompared) => change({ photoCompared })}
            >
              I compared the photo on the document with the person
            </CheckRow>
            <CheckRow
              checked={identity.namesMatch}
              disabled={readOnly}
              onChange={(namesMatch) => change({ namesMatch })}
              hint="The names on the document are the names on the profile."
            >
              The names match
            </CheckRow>
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t border-nw-line-soft pt-4">
            {verified ? (
              <>
                <p className="min-w-0 flex-1 text-sm text-nw-text-2">
                  Verified by hand
                  {identity.verifiedBy ? ` by ${identity.verifiedBy}` : ''}
                  {identity.verifiedAt ? ` on ${formatDateTime(identity.verifiedAt)}` : ''}.
                </p>
                {!readOnly && (
                  <LinkButton onClick={() => onChange({ method: '' }, true)}>
                    Undo the verification
                  </LinkButton>
                )}
              </>
            ) : (
              <>
                <p className="min-w-0 flex-1 text-[13px] text-nw-text-3">
                  {missing || 'Your name and the time are recorded with the report.'}
                </p>
                <DsButton
                  variant="primary"
                  disabled={readOnly || Boolean(missing)}
                  onClick={() => onChange({ method: 'manual' }, true)}
                >
                  Record identity as verified
                </DsButton>
              </>
            )}
          </div>
        </DsCardBody>
      </DsCard>

      <DsCard>
        <DsCardHead
          title="Address"
          actions={
            person?.proofOfAddressOnFile ? (
              <DsPill tone="ok">Proof of residence on the profile</DsPill>
            ) : undefined
          }
        />
        <DsCardBody className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Home address"
            hint={
              isStaff
                ? 'Staff records hold no address. Type it in from the document.'
                : 'Copied from the profile when the report started.'
            }
            htmlFor="identity-address"
            className="sm:col-span-2"
          >
            <Input
              id="identity-address"
              value={identity.address}
              disabled={readOnly}
              maxLength={400}
              onChange={(e) => onChange({ address: e.target.value })}
            />
          </Field>
          <Field label="Proof of address" htmlFor="identity-proof">
            <NativeSelect
              id="identity-proof"
              disabled={readOnly}
              value={proof.type}
              onChange={(e) =>
                onChange({
                  proofOfAddress: e.target.value
                    ? e.target.value + (proof.onFile ? ON_FILE : NOT_ON_FILE)
                    : '',
                })
              }
            >
              <option value="">None seen</option>
              {PROOFS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
              {proof.type && !(PROOFS as readonly string[]).includes(proof.type) && (
                <option value={proof.type}>{proof.type}</option>
              )}
            </NativeSelect>
          </Field>
          <div className="flex items-end">
            <CheckRow
              checked={proof.onFile}
              disabled={readOnly || !proof.type}
              onChange={(onFile) =>
                onChange({ proofOfAddress: proof.type + (onFile ? ON_FILE : NOT_ON_FILE) })
              }
              hint="Whether your rating needs one is shown on the last step."
            >
              A copy is on file
            </CheckRow>
          </div>
          <Field label="Notes" htmlFor="identity-notes" className="sm:col-span-2">
            <Textarea
              id="identity-notes"
              value={identity.notes}
              disabled={readOnly}
              maxLength={1000}
              placeholder="Anything a reviewer should know about how identity was checked"
              onChange={(e) => onChange({ notes: e.target.value })}
            />
          </Field>
        </DsCardBody>
      </DsCard>
    </>
  );
}
