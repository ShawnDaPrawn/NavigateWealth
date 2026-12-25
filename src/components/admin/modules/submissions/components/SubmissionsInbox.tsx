/** The Submissions inbox: its figures, its filters and its rows. */
import { useMemo, useState } from 'react';
import { useSearchInputAutofillGuard } from '@/shared/forms/useSearchInputAutofillGuard';
import { Button } from '../../../../ui/button';
import { DsCard, DsSegmented, DsStat, DsStats, DsState } from '../../../layout/page';
import { ClearFiltersButton, FilterChip } from '../../../layout/page/FilterControls';
import { SUBMISSION_TYPE_CONFIG } from '../constants';
import { useInboxClients } from '../hooks/useSubmissionClient';
import { inboxFigures, isOpen, rowsFor, since, type Show } from '../submissionInbox';
import type { InboxClients, Submission, SubmissionType } from '../types';
import { SubmissionRow, type SubmissionActions } from './SubmissionRow';

const TYPES = Object.keys(SUBMISSION_TYPE_CONFIG) as SubmissionType[];
export type TypeFilter = 'all' | SubmissionType;
/** Rows shown at first, and added each time. */
const PAGE = 100;

const EMPTY: Record<Show, [title: string, text: string]> = {
  open: ['Nothing is waiting', 'Every submission has been handled.'],
  handled: ['Nothing handled yet', 'A submission is here once its task is completed.'],
  all: ['No submissions yet', ''],
};

function Figures({ list, clients }: { list: Submission[]; clients?: InboxClients }) {
  const f = inboxFigures(list, clients);
  return (
    <DsStats>
      <DsStat label="New" value={f.notStarted} meta={f.oldest && since(f.oldest)} />
      <DsStat
        label="Waiting for a task"
        value={f.waiting}
        meta={
          f.unsure > 0 && (
            <span className="font-semibold text-amber-800">
              {f.unsure === 1 ? '1 needs a client match' : `${f.unsure} need a client match`}
            </span>
          )
        }
      />
      <DsStat
        label="Tasks open from here"
        value={f.tasked}
        meta={f.inReview > 0 && `${f.inReview} in review`}
      />
      <DsStat
        label="Handled this week"
        value={f.handled}
        meta={
          f.byHand > 0
            ? `${f.byHand} without a task`
            : f.handled > 0 && 'Their tasks were completed'
        }
      />
    </DsStats>
  );
}

function matches(submission: Submission, clients: InboxClients | undefined, query: string) {
  const { id, submitterName, submitterEmail, payload } = submission;
  const client = clients?.[id]?.client;
  return [
    submitterName,
    submitterEmail,
    id,
    client?.name,
    client?.reference,
    ...Object.values(payload),
  ].some((value) => value !== undefined && String(value).toLowerCase().includes(query));
}

export function SubmissionsInbox({
  submissions,
  show,
  onShow,
  type,
  onType,
  makingId,
  ...actions
}: {
  /** Every submission, newest first. */
  submissions: Submission[];
  show: Show;
  onShow: (show: Show) => void;
  type: TypeFilter;
  onType: (type: TypeFilter) => void;
  makingId: string | null;
} & SubmissionActions) {
  const searchGuard = useSearchInputAutofillGuard({ id: 'submissions-module-search' });
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(PAGE);
  const { data: clients, isError, refetch } = useInboxClients();

  const inView = useMemo(() => rowsFor(submissions, show), [submissions, show]);
  const query = search.trim().toLowerCase();
  const rows = useMemo(
    () =>
      inView.filter(
        (s) => (type === 'all' || s.type === type) && (!query || matches(s, clients, query)),
      ),
    [inView, type, query, clients],
  );
  const filtered = type !== 'all' || query !== '';
  const clear = () => {
    setSearch('');
    onType('all');
  };
  const [emptyTitle, emptyText] = EMPTY[show];

  return (
    <>
      <Figures list={submissions} clients={clients} />

      <div className="ds-toolbar">
        <DsSegmented
          label="Show"
          value={show}
          onChange={(next) => {
            setShown(PAGE);
            onShow(next);
          }}
          options={[
            { value: 'open', label: `Open ${submissions.filter(isOpen).length}` },
            { value: 'handled', label: 'Handled' },
            { value: 'all', label: 'All' },
          ]}
        />
        <span className="grow" />
        <FilterChip
          label="Type"
          value={type}
          allValue="all"
          onChange={onType}
          options={TYPES.map((value) => ({
            value,
            label: SUBMISSION_TYPE_CONFIG[value].label,
            count: inView.filter((s) => s.type === value).length,
          }))}
        />
        <input
          {...searchGuard}
          type="search"
          aria-label="Search submissions"
          placeholder="Search by name or email"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="ds-input max-sm:w-full"
        />
        {filtered && <ClearFiltersButton onClick={clear} />}
      </div>

      {isError && (
        <p role="alert" className="text-sm text-nw-text-2">
          Could not check which clients these are from.{' '}
          <Button size="sm" variant="outline" onClick={() => void refetch()}>
            Try again
          </Button>
        </p>
      )}

      <DsCard className="@container overflow-hidden">
        {rows.length === 0 ? (
          filtered ? (
            <DsState
              title="No submissions match your filters"
              action={<ClearFiltersButton onClick={clear} />}
            />
          ) : (
            <DsState title={emptyTitle}>{emptyText}</DsState>
          )
        ) : (
          <table className="block w-full @4xl:table">
            <caption className="sr-only">Submissions</caption>
            <thead className="hidden bg-nw-paper-3 @4xl:table-header-group">
              <tr className="border-b border-nw-line text-left text-[11px] tracking-[0.12em] text-nw-text-3 uppercase">
                {[
                  ['From', 'w-[22%]'],
                  ['What came in', 'w-[32%]'],
                  ['Received', 'w-[13%]'],
                  ['Task', 'w-[19%]'],
                ].map(([heading, width]) => (
                  <th key={heading} scope="col" className={`px-4 py-3 font-semibold ${width}`}>
                    {heading}
                  </th>
                ))}
                <th scope="col" className="px-4 py-3">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="block @4xl:table-row-group">
              {rows.slice(0, shown).map((submission) => (
                <SubmissionRow
                  key={submission.id}
                  submission={submission}
                  found={clients?.[submission.id]}
                  making={makingId === submission.id}
                  {...actions}
                />
              ))}
            </tbody>
          </table>
        )}
      </DsCard>
      {rows.length > shown && (
        <Button variant="outline" className="w-fit" onClick={() => setShown(shown + PAGE)}>
          Show more
        </Button>
      )}

      <p className="text-[13px] leading-[18px] text-nw-text-3">
        Client portal change requests and Ask Vasco hand-offs become tasks on their own. Quotes,
        contact forms and bookings wait here for “Make a task”. New sign-ups stay in Applications.
      </p>
    </>
  );
}
