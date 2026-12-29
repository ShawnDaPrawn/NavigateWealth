/**
 * Add or change one person behind a company or trust: their role, who they
 * are, what they hold, whether they are politically exposed, and whether their
 * identity has been verified from a document.
 */
import { useId, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '../../../../../ui/dialog';
import { Input } from '../../../../../ui/input';
import { Textarea } from '../../../../../ui/textarea';
import { DsButton, DsMeta, DsPill } from '../../../../layout/page';
import {
  PEP_CATEGORIES,
  roleLabel,
  rolesFor,
  validateRelatedPerson,
  type ComplianceEntity,
  type RelatedPerson,
  type RelatedRole,
} from '../../../../../../shared/compliance';
import { matchesTyped } from '../../../../../../shared/utils/matchesTyped';
import { complianceApi, errorText, type RelatedPersonInput } from '../../api';
import { today } from '../../format';
import { useComplianceMutation } from '../../hooks';
import { Field } from '../../parts';
import { usePeople } from '../../subjects';
import { maskIdNumber } from '../report/reportModel';
import { CheckRow, LinkButton, NativeSelect } from '../wizard/shared';
import { blankPerson, fromPicked, kindWord, parsePercentage, toInput } from './entityHelpers';

const DOCUMENTS = ['Smart ID card', 'Green ID book', 'Passport', 'Driver’s licence'] as const;
const PICK_LIMIT = 8;

export function RelatedPersonDialog({
  entity,
  person,
  open,
  onClose,
}: {
  entity: ComplianceEntity;
  /** The person being changed. Null adds a new one. */
  person: RelatedPerson | null;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        {/* The title and description sit directly in the content so the dialog is named by them. */}
        <DialogTitle>{person ? `Change ${person.fullName}` : 'Add a related person'}</DialogTitle>
        <DialogDescription className="-mt-2">
          Someone who owns, controls or acts for {entity.name}. A report on the{' '}
          {kindWord(entity.kind)} screens every person recorded here.
        </DialogDescription>
        {open && (
          <Body key={person?.id ?? 'new'} entity={entity} person={person} onClose={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Body({
  entity,
  person,
  onClose,
}: {
  entity: ComplianceEntity;
  person: RelatedPerson | null;
  onClose: () => void;
}) {
  const id = useId();
  const { people, byId } = usePeople();
  const [form, setForm] = useState<RelatedPersonInput>(() =>
    person ? toInput(person) : blankPerson(),
  );
  const [percent, setPercent] = useState(
    person?.percentage == null ? '' : String(person.percentage),
  );
  const [query, setQuery] = useState('');
  const [tried, setTried] = useState(false);
  const save = useComplianceMutation((input: RelatedPersonInput) =>
    complianceApi.saveRelatedPerson(entity.id, input, person?.id),
  );

  const set = (patch: Partial<RelatedPersonInput>) =>
    setForm((current) => ({ ...current, ...patch }));
  const natural = form.personType === 'natural';
  const linked = form.linkedId ? (byId.get(form.linkedId) ?? null) : null;
  const percentage = parsePercentage(percent);
  const candidate: RelatedPerson = {
    ...form,
    percentage: Number.isNaN(percentage) ? null : percentage,
    id: person?.id ?? 'new',
    addedAt: person?.addedAt ?? '',
    verifiedBy: form.verifiedBy ?? '',
  };
  const problems = [
    ...(Number.isNaN(percentage)
      ? ['Enter the percentage as a number, for example 25 or 12.5.']
      : []),
    ...validateRelatedPerson(candidate, entity.kind),
  ];

  const matches = useMemo(() => {
    if (!query.trim()) return [];
    return people
      .filter((p) => matchesTyped(query, [p.name, p.idNumber, p.email]))
      .slice(0, PICK_LIMIT);
  }, [people, query]);

  const toggleRole = (role: RelatedRole, on: boolean) =>
    set({ roles: on ? [...form.roles, role] : form.roles.filter((r) => r !== role) });

  const submit = () => {
    setTried(true);
    if (problems.length) return;
    save.mutate(
      { ...form, percentage: candidate.percentage },
      {
        onSuccess: () => {
          toast.success(person ? 'Saved' : `${form.fullName} added`);
          onClose();
        },
        onError: (e) => toast.error(errorText(e)),
      },
    );
  };

  const showsHolding = form.roles.includes('shareholder') || percent.trim() !== '';

  return (
    <>
      <div className="grid gap-5">
        <fieldset className="grid gap-1">
          <legend className="mb-1 text-sm font-medium text-nw-ink">Role</legend>
          <div className="grid gap-x-4 sm:grid-cols-2">
            {rolesFor(entity.kind).map((role) => (
              <CheckRow
                key={role}
                checked={form.roles.includes(role)}
                disabled={save.isPending}
                onChange={(on) => toggleRole(role, on)}
              >
                {roleLabel(role, entity.kind)}
              </CheckRow>
            ))}
          </div>
          {entity.kind === 'company' && (
            <DsMeta>
              Record a senior managing official only when nobody owns 5% or more and nobody controls
              the company another way: it is the last step of the cascade.
            </DsMeta>
          )}
        </fieldset>

        <Field label="This is" htmlFor={`${id}-type`}>
          <NativeSelect
            id={`${id}-type`}
            value={form.personType}
            disabled={save.isPending}
            onChange={(e) =>
              set({
                personType: e.target.value as RelatedPersonInput['personType'],
                ...(e.target.value === 'natural' ? {} : { linkedKind: '', linkedId: '' }),
              })
            }
          >
            <option value="natural">A person</option>
            <option value="company">A company</option>
            <option value="trust">A trust</option>
          </NativeSelect>
        </Field>

        {natural && (
          <div className="grid gap-2 rounded-md border border-nw-line p-3">
            {form.linkedId ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-nw-ink">
                  Linked to {form.linkedKind === 'staff' ? 'staff member' : 'client'}{' '}
                  <b>{linked?.name ?? 'no longer listed'}</b>
                </p>
                <LinkButton onClick={() => set({ linkedKind: '', linkedId: '' })}>
                  Remove the link
                </LinkButton>
              </div>
            ) : (
              <>
                <Field
                  label="Already a client or staff member?"
                  hint="Search to link them. Their details are filled in below and they are not screened twice."
                  htmlFor={`${id}-pick`}
                >
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-nw-text-3"
                      aria-hidden="true"
                    />
                    <Input
                      id={`${id}-pick`}
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search by name or ID number"
                      className="pl-9"
                    />
                  </div>
                </Field>
                {matches.length > 0 && (
                  <ul
                    aria-label="Clients and staff"
                    className="max-h-56 divide-y divide-nw-line-soft overflow-y-auto rounded-md border border-nw-line"
                  >
                    {matches.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          className="flex min-h-[44px] w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-nw-paper"
                          onClick={() => {
                            set(fromPicked(p));
                            setQuery('');
                          }}
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-semibold text-nw-ink">
                              {p.name}
                            </span>
                            <span className="block truncate text-[13px] text-nw-text-3">
                              {maskIdNumber(p.idNumber) || p.email || p.roleLabel}
                            </span>
                          </span>
                          <DsPill>{p.kind === 'staff' ? 'Staff' : 'Client'}</DsPill>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {query.trim() && matches.length === 0 && (
                  <DsMeta>No client or staff member matches. Type their details below.</DsMeta>
                )}
              </>
            )}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={natural ? 'Full name' : 'Registered name'} htmlFor={`${id}-name`}>
            <Input
              id={`${id}-name`}
              value={form.fullName}
              maxLength={200}
              onChange={(e) => set({ fullName: e.target.value })}
            />
          </Field>
          <Field
            label={natural ? 'ID or passport number' : 'Registration or IT number'}
            htmlFor={`${id}-idnumber`}
          >
            <Input
              id={`${id}-idnumber`}
              value={form.idNumber}
              maxLength={40}
              onChange={(e) => set({ idNumber: e.target.value })}
            />
          </Field>
          {natural && (
            <>
              <Field label="Date of birth" htmlFor={`${id}-dob`}>
                <Input
                  id={`${id}-dob`}
                  type="date"
                  value={form.dateOfBirth}
                  max={today()}
                  onChange={(e) => set({ dateOfBirth: e.target.value })}
                />
              </Field>
              <Field label="Nationality" htmlFor={`${id}-nationality`}>
                <Input
                  id={`${id}-nationality`}
                  value={form.nationality}
                  maxLength={80}
                  onChange={(e) => set({ nationality: e.target.value })}
                />
              </Field>
            </>
          )}
          <Field
            label={natural ? 'Residential address' : 'Registered address'}
            htmlFor={`${id}-address`}
            className="sm:col-span-2"
          >
            <Input
              id={`${id}-address`}
              value={form.address}
              maxLength={400}
              onChange={(e) => set({ address: e.target.value })}
            />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Percentage held"
            hint="Of the shares, members’ interest or voting rights. Leave empty when it does not apply."
            htmlFor={`${id}-percent`}
          >
            <Input
              id={`${id}-percent`}
              value={percent}
              inputMode="decimal"
              maxLength={8}
              placeholder="For example 25"
              onChange={(e) => setPercent(e.target.value)}
            />
          </Field>
          {showsHolding && (
            <Field
              label="Held"
              hint="Indirectly means through another company or trust in this list."
              htmlFor={`${id}-holding`}
            >
              <NativeSelect
                id={`${id}-holding`}
                value={form.holding}
                onChange={(e) => set({ holding: e.target.value as RelatedPersonInput['holding'] })}
              >
                <option value="">Not said</option>
                <option value="direct">Directly</option>
                <option value="indirect">Indirectly</option>
              </NativeSelect>
            </Field>
          )}
        </div>

        {!natural && (
          <Field
            label="Who is behind it"
            hint="Name the natural persons who own or control this company or trust, and add each of them as an indirect holder. Leaving this empty is flagged as a gap."
            htmlFor={`${id}-behind`}
          >
            <Textarea
              id={`${id}-behind`}
              rows={2}
              value={form.behind}
              maxLength={1000}
              onChange={(e) => set({ behind: e.target.value })}
            />
          </Field>
        )}

        {natural && (
          <div className="grid gap-2">
            <CheckRow
              checked={form.pep}
              onChange={(pep) => set({ pep, ...(pep ? {} : { pepCategory: '' }) })}
              hint="Including a family member or close associate of one."
            >
              Politically exposed
            </CheckRow>
            {form.pep && (
              <Field label="What kind" htmlFor={`${id}-pep`}>
                <NativeSelect
                  id={`${id}-pep`}
                  value={form.pepCategory}
                  onChange={(e) => set({ pepCategory: e.target.value })}
                >
                  <option value="">Choose</option>
                  {PEP_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                  {form.pepCategory &&
                    !(PEP_CATEGORIES as readonly string[]).includes(form.pepCategory) && (
                      <option value={form.pepCategory}>{form.pepCategory}</option>
                    )}
                </NativeSelect>
              </Field>
            )}
          </div>
        )}

        <div className="grid gap-3 border-t border-nw-line-soft pt-4">
          <CheckRow
            checked={form.verified}
            onChange={(verified) =>
              set({
                verified,
                ...(verified && !form.verifiedOn ? { verifiedOn: today() } : {}),
              })
            }
            hint="A person looked at the original document. Nothing is checked against Home Affairs, CIPC or the Master’s Office."
          >
            Identity verified from a document
          </CheckRow>
          {form.verified ? (
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Document seen" htmlFor={`${id}-doc`}>
                <Input
                  id={`${id}-doc`}
                  list={`${id}-docs`}
                  value={form.documentSeen}
                  maxLength={200}
                  onChange={(e) => set({ documentSeen: e.target.value })}
                />
                <datalist id={`${id}-docs`}>
                  {DOCUMENTS.map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </Field>
              <Field label="Date seen" htmlFor={`${id}-seen`}>
                <Input
                  id={`${id}-seen`}
                  type="date"
                  value={form.verifiedOn}
                  max={today()}
                  onChange={(e) => set({ verifiedOn: e.target.value })}
                />
              </Field>
              <Field label="Seen by" hint="Empty records your name." htmlFor={`${id}-by`}>
                <Input
                  id={`${id}-by`}
                  value={form.verifiedBy ?? ''}
                  maxLength={120}
                  onChange={(e) => set({ verifiedBy: e.target.value })}
                />
              </Field>
            </div>
          ) : (
            <Field
              label="Why not"
              hint="A beneficial owner, or the person acting on behalf, needs a verified identity or a reason before a report can be finalised."
              htmlFor={`${id}-reason`}
            >
              <Textarea
                id={`${id}-reason`}
                rows={2}
                value={form.notVerifiedReason}
                maxLength={1000}
                onChange={(e) => set({ notVerifiedReason: e.target.value })}
              />
            </Field>
          )}
        </div>
      </div>

      {tried && problems.length > 0 && (
        <p role="alert" className="text-[13px] text-red-700">
          {problems[0]}
        </p>
      )}
      <DialogFooter className="gap-2">
        <DsButton onClick={onClose} disabled={save.isPending}>
          Cancel
        </DsButton>
        <DsButton variant="primary" onClick={submit} disabled={save.isPending}>
          {save.isPending ? 'Saving' : person ? 'Save' : 'Add the person'}
        </DsButton>
      </DialogFooter>
    </>
  );
}
