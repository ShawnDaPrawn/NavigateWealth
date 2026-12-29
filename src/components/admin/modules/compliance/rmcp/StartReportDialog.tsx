/**
 * Start a risk report: choose who it is for, then say why. A person who
 * already has a draft continues that draft: there is never a second one.
 */
import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight, Plus, Search } from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '../../../../ui/dialog';
import { Input } from '../../../../ui/input';
import { cn } from '../../../../ui/utils';
import { DsButton, DsPill, DsSegmented, Notice } from '../../../layout/page';
import {
  isEntityKind,
  type EntityKind,
  type RiskReport,
  type SubjectKind,
} from '../../../../../shared/compliance';
import { complianceApi, errorText, type NewReport } from '../api';
import { useComplianceMutation, useReports, useRmcp } from '../hooks';
import type { CompliancePages } from '../pages';
import { BandPill, Field, LoadingRows } from '../parts';
import { entityToPerson, useSubjects } from '../entities';
import type { Person } from '../subjects';
import { EntityDialog } from './entity/EntityDialog';
import {
  OTHER_REASON,
  draftFor,
  identityFromProfile,
  isReviewReason,
  lastFinalised,
  profileAnswers,
  reasonsFor,
} from './reportHelpers';

export interface StartReportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pages: CompliancePages;
  /** Skip choosing a person: the report is for this one. */
  preset?: Person;
}

const KINDS: ReadonlyArray<{ value: SubjectKind; label: string }> = [
  { value: 'individual', label: 'Client' },
  { value: 'staff', label: 'Staff' },
  { value: 'company', label: 'Company' },
  { value: 'trust', label: 'Trust' },
];

/** How many people the picker lists before asking for a search. */
const PICK_LIMIT = 40;

const maskId = (idNumber: string) => (idNumber ? idNumber.slice(0, 6) + ' ••••' : '');

/** What the picker calls each kind: the field label, the list, and its empty state. */
const WORDS: Record<SubjectKind, { one: string; many: string; none: string }> = {
  individual: { one: 'Client', many: 'Clients', none: 'There are no clients yet.' },
  staff: { one: 'Staff member', many: 'Staff members', none: 'There are no staff members yet.' },
  company: {
    one: 'Company',
    many: 'Companies',
    none: 'No company is on record yet. Add one to start its report.',
  },
  trust: {
    one: 'Trust',
    many: 'Trusts',
    none: 'No trust is on record yet. Add one to start its report.',
  },
};

/** Drawn afresh each time it opens: whoever was picked last is not picked for the next person. */
export function StartReportDialog(props: StartReportDialogProps) {
  return props.open ? <StartReport key={props.preset?.id} {...props} /> : null;
}

function StartReport({ open, onOpenChange, pages, preset }: StartReportDialogProps) {
  const rmcp = useRmcp();
  const reports = useReports();
  const { people, isLoading: peopleLoading, missing } = useSubjects();
  const [adding, setAdding] = useState<EntityKind | null>(null);
  const create = useComplianceMutation((input: NewReport) => complianceApi.createReport(input));

  const [kind, setKind] = useState<SubjectKind>(preset?.kind ?? 'individual');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Person | null>(preset ?? null);
  const [stage, setStage] = useState<'who' | 'why'>(preset ? 'why' : 'who');
  const [reason, setReason] = useState('');
  const [other, setOther] = useState('');
  const [carry, setCarry] = useState(true);
  const formId = useId();

  const live = rmcp.data?.live ?? null;
  const all = useMemo(() => reports.data ?? [], [reports.data]);
  const forEntity = isEntityKind(kind);
  // A firm whose RMCP was approved before companies and trusts went live keeps
  // those frameworks as drafts until it approves a version that switches them on.
  const kindOff = Boolean(live && live.frameworks[kind]?.status !== 'live');
  const framework = picked && live ? live.frameworks[picked.kind] : null;
  const openConfig = () => {
    onOpenChange(false);
    pages.openRmcp('config', 'factors');
  };

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return people.filter(
      (p) =>
        p.kind === kind &&
        (!q ||
          (p.name + ' ' + p.idNumber + ' ' + (p.registrationNumber ?? '') + ' ' + p.email)
            .toLowerCase()
            .includes(q)),
    );
  }, [people, kind, query]);

  const draft = picked ? draftFor(all, picked.id) : null;
  const last = picked ? lastFinalised(all, picked.id) : null;
  const reasons = picked ? reasonsFor(picked.kind, Boolean(last)) : [];
  const chosenReason = reason || reasons[0] || '';
  const canCarry = Boolean(
    last && live?.automation.copyLastAnswers && isReviewReason(chosenReason),
  );
  const fromProfile = picked && framework ? profileAnswers(framework, picked) : null;
  const reasonText = chosenReason === OTHER_REASON ? other.trim() : chosenReason;

  const close = () => onOpenChange(false);
  const openDraft = (report: RiskReport) => {
    close();
    pages.openReport(report.id);
  };

  const start = () => {
    if (!picked || !framework || !reasonText) return;
    create.mutate(
      {
        subjectId: picked.id,
        subjectKind: picked.kind,
        subjectName: picked.name,
        reason: reasonText,
        ...(canCarry && carry && last
          ? { carryFrom: last.id }
          : { answers: fromProfile?.answers ?? {}, prefilled: fromProfile?.prefilled ?? [] }),
        // A company or trust has no identity document: step 2 confirms its
        // registration details and the people behind it.
        ...(isEntityKind(picked.kind) ? {} : { identity: identityFromProfile(picked) }),
      },
      {
        onSuccess: (report) => {
          toast.success(`Report ${report.number} started for ${report.subjectName}`);
          openDraft(report);
        },
        onError: (e) => toast.error(errorText(e)),
      },
    );
  };

  const frameworkOff = Boolean(framework && framework.status !== 'live');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogTitle>Start a risk report</DialogTitle>
        <DialogDescription className="-mt-2">
          {stage === 'who'
            ? 'Choose who the report is for. Clients, staff, companies and trusts each have their own questions and scoring.'
            : 'Say why the report is being done. The reason is kept with the report.'}
        </DialogDescription>

        {rmcp.isLoading || reports.isLoading ? (
          <LoadingRows rows={4} label="Loading" />
        ) : !live ? (
          <Notice
            kind="attention"
            title="The RMCP has not been approved yet."
            action={
              <button
                type="button"
                className="text-sm font-semibold underline"
                onClick={() => {
                  close();
                  pages.openRmcp('config');
                }}
              >
                Open the configuration
              </button>
            }
          >
            A report is scored with the approved version, so reports can start once the key
            individual approves the first one.
          </Notice>
        ) : stage === 'who' ? (
          <div className="grid gap-4">
            <DsSegmented
              label="Type of person"
              value={kind}
              options={KINDS}
              onChange={(next) => {
                setKind(next);
                setPicked(null);
              }}
              className="max-w-full overflow-x-auto"
            />

            {kindOff ? (
              <Notice
                kind="attention"
                title={`Reports for ${WORDS[kind].many.toLowerCase()} are not switched on in the approved RMCP.`}
                action={
                  <button
                    type="button"
                    className="text-sm font-semibold underline"
                    onClick={openConfig}
                  >
                    Open the configuration
                  </button>
                }
              >
                Your approved version still holds this framework as a draft. Under Configuration,
                choose {WORDS[kind].one} as the account type, review the questions, switch the
                framework to live, save the draft and have the key individual approve it. Reports
                can start as soon as that version is live.
              </Notice>
            ) : (
              <>
                <Field label={WORDS[kind].one} htmlFor={formId + '-q'}>
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-nw-text-3"
                      aria-hidden="true"
                    />
                    <Input
                      id={formId + '-q'}
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={
                        forEntity
                          ? 'Search by name or registration number'
                          : 'Search by name or ID number'
                      }
                      className="pl-9"
                    />
                  </div>
                </Field>

                {peopleLoading ? (
                  <LoadingRows rows={3} label="Loading people" />
                ) : matches.length === 0 ? (
                  <p className="rounded-md border border-nw-line px-4 py-6 text-center text-sm text-nw-text-3">
                    {missing && !people.some((p) => p.kind === kind)
                      ? `The ${missing} records could not be loaded. Reload the page to try again.`
                      : query.trim()
                        ? 'No one matches that search.'
                        : WORDS[kind].none}
                  </p>
                ) : (
                  <ul
                    aria-label={WORDS[kind].many}
                    className="max-h-72 divide-y divide-nw-line-soft overflow-y-auto rounded-md border border-nw-line"
                  >
                    {matches.slice(0, PICK_LIMIT).map((p) => {
                      const rated = lastFinalised(all, p.id);
                      const inProgress = draftFor(all, p.id);
                      const on = picked?.id === p.id;
                      return (
                        <li key={p.id}>
                          <button
                            type="button"
                            aria-pressed={on}
                            onClick={() => setPicked(p)}
                            className={cn(
                              'flex min-h-[52px] w-full items-center gap-3 px-3 py-2 text-left text-sm',
                              on ? 'bg-nw-violet-50' : 'hover:bg-nw-paper',
                            )}
                          >
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-semibold text-nw-ink">
                                {p.name}
                              </span>
                              <span className="block truncate text-[13px] text-nw-text-3">
                                {p.kind === 'staff'
                                  ? p.roleLabel
                                  : isEntityKind(p.kind)
                                    ? [p.roleLabel, p.registrationNumber]
                                        .filter(Boolean)
                                        .join(' · ')
                                    : maskId(p.idNumber) ||
                                      p.email ||
                                      'No ID number on the profile'}
                              </span>
                            </span>
                            <span className="flex shrink-0 flex-col items-end gap-1">
                              {rated ? <BandPill band={rated.band} /> : <DsPill>No report</DsPill>}
                              {inProgress && <DsPill tone="info">Draft in progress</DsPill>}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {matches.length > PICK_LIMIT && (
                  <p className="text-[13px] text-nw-text-3">
                    Showing the first {PICK_LIMIT} of {matches.length}. Search to narrow the list.
                  </p>
                )}
                {forEntity && (
                  <div>
                    <DsButton size="sm" onClick={() => setAdding(kind as EntityKind)}>
                      <Plus className="size-4" aria-hidden="true" />
                      Add a {kind}
                    </DsButton>
                  </div>
                )}
              </>
            )}

            {forEntity ? (
              <p className="text-[13px] text-nw-text-3">
                Companies and trusts are kept in Compliance, not in Client Management. The report
                screens the {kind} and every person recorded behind it, so add those people on its
                record before or during the report.
              </p>
            ) : (
              <p className="text-[13px] text-nw-text-3">
                Someone who is not on the system yet cannot be reported on: the report needs a
                profile to live on. Add the person as a client or staff member first.{' '}
                <Link
                  to="/admin?module=clients"
                  className="font-semibold text-nw-violet underline underline-offset-2"
                >
                  Open Client Management
                </Link>
              </p>
            )}
          </div>
        ) : picked ? (
          <div className="grid gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-nw-line px-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-nw-ink">{picked.name}</p>
                <p className="truncate text-[13px] text-nw-text-3">{picked.roleLabel}</p>
              </div>
              {last ? <BandPill band={last.band} /> : <DsPill>No report</DsPill>}
            </div>

            {draft ? (
              <Notice kind="attention" title={`Draft ${draft.number} is already in progress.`}>
                Continue it rather than starting another. A person has one draft at a time.
              </Notice>
            ) : frameworkOff ? (
              <Notice
                kind="attention"
                title="Reports for this type are not switched on in the approved RMCP."
                action={
                  <button
                    type="button"
                    className="text-sm font-semibold underline"
                    onClick={openConfig}
                  >
                    Open the configuration
                  </button>
                }
              >
                Its framework is still a draft. Under Configuration, switch it to live, save, and
                have the key individual approve the new version.
              </Notice>
            ) : (
              <>
                <fieldset className="grid gap-2">
                  <legend className="mb-1 text-sm font-medium text-nw-ink">
                    Why is this report being done?
                  </legend>
                  {reasons.map((r) => (
                    <label
                      key={r}
                      className={cn(
                        'flex min-h-[44px] cursor-pointer items-center gap-3 rounded-md border px-3 py-2 text-sm',
                        chosenReason === r
                          ? 'border-nw-violet bg-nw-violet-50 text-nw-ink'
                          : 'border-nw-line text-nw-text-2 hover:bg-nw-paper',
                      )}
                    >
                      <input
                        type="radio"
                        name={formId + '-reason'}
                        className="accent-nw-violet"
                        checked={chosenReason === r}
                        onChange={() => setReason(r)}
                      />
                      {r}
                    </label>
                  ))}
                </fieldset>

                {chosenReason === OTHER_REASON && (
                  <Field label="Reason" htmlFor={formId + '-other'}>
                    <Input
                      id={formId + '-other'}
                      value={other}
                      maxLength={200}
                      onChange={(e) => setOther(e.target.value)}
                      placeholder="Say why in a few words"
                    />
                  </Field>
                )}

                {canCarry && last && (
                  <label className="flex min-h-[44px] cursor-pointer items-start gap-3 text-sm text-nw-text-2">
                    <input
                      type="checkbox"
                      className="mt-1 size-4 accent-nw-violet"
                      checked={carry}
                      onChange={(e) => setCarry(e.target.checked)}
                    />
                    <span>
                      <span className="block font-medium text-nw-ink">
                        Carry over the answers from {last.number}
                      </span>
                      <span className="block text-[13px] text-nw-text-3">
                        Each answer is marked so you can confirm or change it.
                        {last.rmcpVersion !== live.version &&
                          ` Questions whose answers changed in RMCP version ${live.version} are asked again.`}{' '}
                        Identity, screening and adverse media are always done again.
                      </span>
                    </span>
                  </label>
                )}

                <p className="text-[13px] text-nw-text-3">
                  {isEntityKind(picked.kind)
                    ? 'Step 2 confirms the registration details against the document you saw, and checks the people behind it. Nothing is looked up at CIPC or the Master’s Office.'
                    : picked.kind === 'staff'
                      ? 'The ID or passport number is copied from the staff record, which holds no address.'
                      : 'The ID or passport number and the address are copied from the profile.'}
                  {fromProfile && fromProfile.prefilled.length > 0 && !(canCarry && carry)
                    ? ` ${fromProfile.prefilled.length === 1 ? 'One answer is' : fromProfile.prefilled.length + ' answers are'} filled in from the profile for you to confirm.`
                    : ''}
                </p>
              </>
            )}
          </div>
        ) : null}

        <DialogFooter className="gap-2">
          {stage === 'why' && !preset && live && (
            <DsButton onClick={() => setStage('who')} disabled={create.isPending}>
              Back
            </DsButton>
          )}
          <DsButton onClick={close} disabled={create.isPending}>
            Cancel
          </DsButton>
          {live && picked && draft ? (
            <DsButton variant="primary" onClick={() => openDraft(draft)}>
              Continue the draft
              <ArrowRight className="size-4" aria-hidden="true" />
            </DsButton>
          ) : live && stage === 'who' ? (
            <DsButton
              variant="primary"
              disabled={!picked || kindOff}
              onClick={() => setStage('why')}
            >
              Continue
              <ArrowRight className="size-4" aria-hidden="true" />
            </DsButton>
          ) : live ? (
            <DsButton
              variant="primary"
              disabled={!picked || !reasonText || frameworkOff || create.isPending}
              onClick={start}
            >
              {create.isPending ? 'Starting' : 'Start report'}
            </DsButton>
          ) : null}
        </DialogFooter>
      </DialogContent>
      <EntityDialog
        kind={adding}
        onClose={() => setAdding(null)}
        onCreated={(entity) => {
          setAdding(null);
          setQuery('');
          setPicked(entityToPerson(entity));
        }}
      />
    </Dialog>
  );
}
