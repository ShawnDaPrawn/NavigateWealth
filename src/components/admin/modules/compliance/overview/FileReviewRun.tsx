/**
 * A file review in progress: choose the adviser and the period, pick client
 * files, tick anything missing or wrong on each, and finish. Nothing is saved
 * until the review is finished.
 */
import { useMemo, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { toast } from 'sonner';
import { Checkbox } from '../../../../ui/checkbox';
import { Input } from '../../../../ui/input';
import { Textarea } from '../../../../ui/textarea';
import { cn } from '../../../../ui/utils';
import {
  DsButton,
  DsCard,
  DsCardBody,
  DsCardHead,
  DsMeta,
  DsPill,
  useConfirm,
} from '../../../layout/page';
import { complianceApi, errorText } from '../api';
import { useComplianceMutation } from '../hooks';
import { plural, today } from '../format';
import { BackLink, Field, StickyFooter } from '../parts';
import { SearchBox, SelectBox } from '../registers/controls';
import { usePeople } from '../subjects';
import { periodLabel, sample } from './fileReviews';
import { matchesTyped } from '../../../../../shared/utils/matchesTyped';

interface ReviewFile {
  id: string;
  client: string;
  failed: number[];
  note: string;
}

const MAX_FILES = 50;

export function FileReviewRun({
  checks,
  onClose,
  onOpenBreaches,
}: {
  checks: string[];
  onClose: () => void;
  onOpenBreaches: () => void;
}) {
  const { people, isLoading, clientsFailed } = usePeople();
  const { confirm, confirmDialog } = useConfirm();
  const save = useComplianceMutation(complianceApi.addFileReview);

  const [adviserId, setAdviserId] = useState('');
  const [period, setPeriod] = useState(periodLabel(today()));
  const [files, setFiles] = useState<ReviewFile[]>([]);
  const [openFile, setOpenFile] = useState<string | null>(null);
  const [anyClient, setAnyClient] = useState(false);
  const [search, setSearch] = useState('');
  const [tried, setTried] = useState(false);

  const staff = useMemo(() => people.filter((p) => p.kind === 'staff'), [people]);
  const clients = useMemo(() => people.filter((p) => p.kind === 'individual'), [people]);
  const adviser = staff.find((s) => s.id === adviserId);
  const own = useMemo(
    () => clients.filter((c) => adviserId && c.adviserId === adviserId),
    [clients, adviserId],
  );
  // An adviser with no clients linked to them falls back to the whole book.
  const showAll = anyClient || own.length === 0;
  const pool = showAll ? clients : own;
  const picked = new Set(files.map((f) => f.id));
  const matches = pool
    .filter((c) => !picked.has(c.id) && matchesTyped(search, [c.name]))
    .slice(0, 8);

  const add = (ids: ReadonlyArray<{ id: string; name: string }>) =>
    setFiles((current) => {
      const have = new Set(current.map((f) => f.id));
      const next = [...current];
      for (const c of ids) {
        if (have.has(c.id) || next.length >= MAX_FILES) continue;
        next.push({ id: c.id, client: c.name, failed: [], note: '' });
      }
      return next;
    });
  const patch = (id: string, change: Partial<ReviewFile>) =>
    setFiles((current) => current.map((f) => (f.id === id ? { ...f, ...change } : f)));

  const clean = files.filter((f) => f.failed.length === 0).length;
  const findings = files.reduce((sum, f) => sum + f.failed.length, 0);
  const problems = {
    adviser: !adviser ? 'Choose the adviser whose files you are reviewing.' : '',
    period: !period.trim() ? 'Say which period the review covers.' : '',
    files: files.length === 0 ? 'Pick at least one client file.' : '',
  };

  const leave = async () => {
    if (files.length === 0) return onClose();
    const ok = await confirm({
      title: 'Leave this review?',
      description: 'What you have checked so far is not saved.',
      confirmLabel: 'Leave',
      cancelLabel: 'Keep reviewing',
      destructive: true,
    });
    if (ok) onClose();
  };

  const finish = () => {
    setTried(true);
    if (!adviser || problems.period || problems.files) return;
    save.mutate(
      {
        adviser: adviser.name,
        period: period.trim(),
        checks,
        files: files.map((f) => ({
          client: f.client,
          failed: [...f.failed].sort((a, b) => a - b),
          note: f.note.trim(),
        })),
      },
      {
        onSuccess: () => {
          if (findings) {
            toast.success(
              `Review saved. ${plural(findings, 'finding')} added to the breaches register`,
              { action: { label: 'Open register', onClick: onOpenBreaches } },
            );
          } else {
            toast.success('Review saved. No findings');
          }
          onClose();
        },
        onError: (err) => toast.error(errorText(err)),
      },
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <BackLink onClick={() => void leave()}>Back to file reviews</BackLink>
      <div>
        <h2 className="text-xl font-semibold text-nw-ink">New file review</h2>
        <p className="mt-1 text-sm text-nw-text-2">
          {adviser ? `${adviser.name} · ` : ''}
          {period || 'No period yet'} · {plural(files.length, 'file')} picked
        </p>
      </div>

      <DsCard aria-label="Who and when">
        <DsCardBody className="grid gap-4 sm:grid-cols-2">
          <Field label="Adviser" htmlFor="fr-adviser" error={tried ? problems.adviser : ''}>
            <SelectBox
              id="fr-adviser"
              value={adviserId}
              onChange={(id) => {
                setAdviserId(id);
                setAnyClient(false);
              }}
              placeholder={isLoading ? 'Loading staff…' : 'Choose an adviser'}
              options={staff.map((s) => ({
                value: s.id,
                label:
                  s.roleLabel && s.roleLabel !== 'Staff' ? `${s.name} (${s.roleLabel})` : s.name,
              }))}
            />
          </Field>
          <Field
            label="Period"
            htmlFor="fr-period"
            hint="The month or quarter the files come from."
            error={tried ? problems.period : ''}
          >
            <Input
              id="fr-period"
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              maxLength={60}
            />
          </Field>
        </DsCardBody>
      </DsCard>

      <DsCard aria-label="Client files" className="overflow-hidden">
        <DsCardHead
          as="h3"
          title="Client files to check"
          actions={
            <DsButton
              size="sm"
              className="max-sm:min-h-[44px]"
              disabled={pool.filter((c) => !picked.has(c.id)).length === 0}
              onClick={() =>
                add(
                  sample(
                    pool.filter((c) => !picked.has(c.id)),
                    3,
                  ),
                )
              }
            >
              Pick 3 at random
            </DsButton>
          }
        />
        <div className="ds-toolbar">
          <SearchBox value={search} onChange={setSearch} label="Search clients" />
          {adviser && own.length > 0 && (
            <label className="flex min-h-[44px] items-center gap-2 text-sm text-nw-text-2 sm:min-h-0">
              <Checkbox checked={anyClient} onCheckedChange={(v) => setAnyClient(v === true)} />
              Show every client, not only {adviser.name}’s
            </label>
          )}
        </div>
        <DsCardBody className="flex flex-col gap-3">
          <DsMeta>
            {!adviser
              ? 'Choose an adviser to see their clients, or search every client.'
              : showAll && own.length === 0
                ? `No clients are linked to ${adviser.name}, so every client is shown.`
                : showAll
                  ? 'Showing every client.'
                  : `Showing ${plural(own.length, 'client')} looked after by ${adviser.name}.`}
          </DsMeta>
          {matches.length > 0 ? (
            <ul className="flex flex-wrap gap-2">
              {matches.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    className="ds-chip min-h-[44px] sm:min-h-0"
                    onClick={() => add([c])}
                    aria-label={`Add ${c.name}`}
                  >
                    + {c.name}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <DsMeta>
              {isLoading
                ? 'Loading clients…'
                : clientsFailed
                  ? 'The client records could not be loaded. Reload the page to try again.'
                  : search.trim()
                    ? 'No client matches that name.'
                    : pool.length
                      ? 'Every client here has been picked.'
                      : 'There are no clients to pick from yet.'}
            </DsMeta>
          )}
          {tried && problems.files && (
            <p role="alert" className="text-[13px] text-red-700">
              {problems.files}
            </p>
          )}
        </DsCardBody>
      </DsCard>

      {files.map((file) => {
        const open = openFile === file.id;
        return (
          <DsCard key={file.id} aria-label={`File: ${file.client}`} className="overflow-hidden">
            <div className="flex items-center gap-2 px-[18px] py-3">
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpenFile(open ? null : file.id)}
                className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 text-left"
              >
                <ChevronDown
                  className={cn('size-4 shrink-0 transition-transform', !open && '-rotate-90')}
                  aria-hidden="true"
                />
                <b className="min-w-0 flex-1 truncate text-sm font-semibold text-nw-ink">
                  {file.client}
                </b>
                {file.failed.length ? (
                  <DsPill tone="warn">{plural(file.failed.length, 'finding')}</DsPill>
                ) : (
                  <DsPill tone="ok">Clean</DsPill>
                )}
              </button>
              <button
                type="button"
                aria-label={`Remove ${file.client} from the review`}
                onClick={() => setFiles((current) => current.filter((f) => f.id !== file.id))}
                className="flex size-11 shrink-0 items-center justify-center rounded text-nw-text-3 hover:text-nw-ink sm:size-8"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
            {open && (
              <div className="grid gap-3 border-t border-nw-line-soft px-[18px] py-4">
                <p className="text-[13px] text-nw-text-3">
                  Tick anything that is missing or wrong. Leave a check unticked when it is on file
                  or does not apply.
                </p>
                <ul className="grid gap-1">
                  {checks.map((check, index) => {
                    const failed = file.failed.includes(index);
                    return (
                      <li key={check}>
                        <label
                          className={cn(
                            'flex min-h-[44px] cursor-pointer items-center gap-3 rounded-[4px] border px-3 py-2 text-sm',
                            failed
                              ? 'border-amber-300 bg-nw-amber-100 text-nw-ink'
                              : 'border-nw-line-soft text-nw-text-2',
                          )}
                        >
                          <Checkbox
                            checked={failed}
                            onCheckedChange={(v) =>
                              patch(file.id, {
                                failed:
                                  v === true
                                    ? [...file.failed, index]
                                    : file.failed.filter((i) => i !== index),
                              })
                            }
                            aria-label={`Missing or wrong: ${check}`}
                          />
                          <span className="flex-1">{check}</span>
                          {failed && (
                            <span className="text-[12.5px] font-medium">Missing or wrong</span>
                          )}
                        </label>
                      </li>
                    );
                  })}
                </ul>
                <Field label="Notes for the adviser" htmlFor={`fr-note-${file.id}`}>
                  <Textarea
                    id={`fr-note-${file.id}`}
                    rows={2}
                    value={file.note}
                    onChange={(e) => patch(file.id, { note: e.target.value })}
                    maxLength={2000}
                  />
                </Field>
              </div>
            )}
          </DsCard>
        );
      })}

      <StickyFooter
        note={
          files.length
            ? `${clean} of ${files.length} files clean. Findings are added to the Breaches and non-compliance register.`
            : 'Findings are added to the Breaches and non-compliance register for follow-up.'
        }
      >
        <DsButton onClick={() => void leave()}>Cancel</DsButton>
        <DsButton variant="primary" disabled={save.isPending} onClick={finish}>
          {save.isPending ? 'Saving' : 'Finish review'}
        </DsButton>
      </StickyFooter>
      {confirmDialog}
    </div>
  );
}
