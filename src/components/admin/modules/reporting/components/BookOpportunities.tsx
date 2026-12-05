/**
 * BookOpportunities — the conversations worth having.
 *
 * Book insights says what the practice looks after; this says where the next
 * piece of work is. Each row is a screen over the book ("within ten years of
 * retirement", "no life cover on record"), with the people behind it one click
 * away and a call list to take with you. Ask Vasco answers "who should I
 * call?" from these same lists.
 *
 * A screen describes a record. It is a reason for an adviser to look, not a
 * needs analysis, and the wording here keeps to that.
 */

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { ChevronDown, Download, Info, RefreshCw } from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../ui/select';
import { Button } from '../../../../ui/button';
import { Skeleton } from '../../../../ui/skeleton';
import { ErrorState, StatCard } from '../../../layout/page';
import { reportingKeys } from '../../../../../utils/queryKeys';
import { bookInsightsApi } from '../api';
import { formatRand, formatRandCompact } from '../bookInsightsFormat';
import {
  ALL_ADVISERS,
  advisersIn,
  callListCsv,
  callListFileName,
  forAdviser,
  peopleFlagged,
} from '../bookOpportunities';
import type { BookOpportunity } from '../types';

const STALE_TIME = 5 * 60 * 1000;

/** How many people a list shows before "Show all". */
const FIRST_PEOPLE = 10;

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function downloadCallList(opportunity: BookOpportunity) {
  const blob = new Blob([callListCsv(opportunity, opportunity.clients)], {
    type: 'text/csv;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = callListFileName(opportunity.title);
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function OpportunityRow({
  opportunity,
  open,
  onToggle,
}: {
  opportunity: BookOpportunity;
  open: boolean;
  onToggle: () => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const listId = `opportunity-${opportunity.id}`;
  const shown = showAll ? opportunity.clients : opportunity.clients.slice(0, FIRST_PEOPLE);
  const hidden = opportunity.clients.length - shown.length;

  return (
    <li className="ds-card overflow-hidden">
      <h3 className="m-0">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={listId}
          className="flex w-full items-start gap-4 px-5 py-4 text-left transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-nw-violet"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-gray-900">{opportunity.title}</span>
            <span className="mt-1 block text-sm font-normal text-gray-600">
              {opportunity.conversation}
            </span>
          </span>
          <span className="shrink-0 text-right">
            <span className="block text-sm font-semibold tabular-nums text-gray-900">
              {plural(opportunity.people, 'person', 'people')}
            </span>
            {opportunity.sizeLabel && opportunity.size > 0 && (
              <span
                className="mt-1 block text-xs font-normal tabular-nums text-gray-500"
                title={formatRand(opportunity.size)}
              >
                {formatRandCompact(opportunity.size)} · {opportunity.sizeLabel.toLowerCase()}
              </span>
            )}
          </span>
          <ChevronDown
            className={`mt-0.5 h-4 w-4 shrink-0 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
      </h3>

      {open && (
        <div id={listId} className="border-t border-gray-100">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-gray-500">
                <tr>
                  <th scope="col" className="px-5 py-2.5 font-medium">
                    Client
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Adviser
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    What the record shows
                  </th>
                  {opportunity.sizeLabel && (
                    <th scope="col" className="px-5 py-2.5 text-right font-medium">
                      {opportunity.sizeLabel}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {shown.map((client) => (
                  <tr key={client.clientId}>
                    <th scope="row" className="px-5 py-2.5 text-left font-medium">
                      <Link
                        to={`/admin?module=clients&clientId=${encodeURIComponent(client.clientId)}`}
                        className="text-nw-violet underline-offset-2 hover:underline"
                      >
                        {client.name}
                      </Link>
                    </th>
                    <td
                      className={`px-3 py-2.5 ${client.adviser === 'Unassigned' ? 'text-gray-400' : 'text-gray-700'}`}
                    >
                      {client.adviser}
                    </td>
                    <td className="px-3 py-2.5 text-gray-700">{client.detail}</td>
                    {opportunity.sizeLabel && (
                      <td className="px-5 py-2.5 text-right tabular-nums text-gray-900">
                        {formatRand(client.size)}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t border-gray-100 px-5 py-3">
            {hidden > 0 && (
              <Button variant="outline" size="sm" onClick={() => setShowAll(true)}>
                Show all {opportunity.clients.length}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              className="gap-2"
              onClick={() => downloadCallList(opportunity)}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Download call list
            </Button>
            {opportunity.notAssessed > 0 && opportunity.needs && (
              <span className="ds-meta ml-auto">
                {plural(opportunity.notAssessed, 'more person', 'more people')} could not be
                checked: no {opportunity.needs.replace(/^an? /, '')} on their profile.
              </span>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

export function BookOpportunities() {
  const [adviser, setAdviser] = useState<string>(ALL_ADVISERS);
  const [openId, setOpenId] = useState<string | null | undefined>(undefined);

  const { data, error, isLoading, isFetching, refetch } = useQuery({
    queryKey: reportingKeys.bookInsights('all'),
    queryFn: () => bookInsightsApi.get('all'),
    staleTime: STALE_TIME,
  });

  const all = useMemo(() => data?.opportunities ?? [], [data?.opportunities]);
  const advisers = useMemo(() => advisersIn(all), [all]);
  const flagged = useMemo(
    () => forAdviser(all, adviser).filter((opportunity) => opportunity.people > 0),
    [all, adviser],
  );

  if (isLoading) {
    return (
      <div aria-busy="true" aria-label="Loading opportunities" className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
          {Array.from({ length: 3 }, (_, index) => (
            <Skeleton key={index} className="h-24 rounded-xl" />
          ))}
        </div>
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-20 rounded-xl" />
        ))}
      </div>
    );
  }
  if (error || !data) {
    return (
      <ErrorState
        title="Couldn't load the opportunities"
        onRetry={() => void refetch()}
        details={error instanceof Error ? error.message : undefined}
      />
    );
  }

  // Open the first list until the person chooses; null means they closed it.
  const open = openId === undefined ? (flagged[0]?.id ?? null) : openId;
  const sized = flagged.filter((opportunity) => opportunity.sizeLabel && opportunity.size > 0);
  const largest = sized[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Select value={adviser} onValueChange={setAdviser}>
          <SelectTrigger className="w-[220px]" aria-label="Adviser">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_ADVISERS}>All advisers</SelectItem>
            {advisers.map((name) => (
              <SelectItem key={name} value={name}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button asChild variant="outline" size="sm" className="ml-auto">
          <Link to="/admin?module=advice-engine">Ask Vasco about these</Link>
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void refetch()}
          disabled={isFetching}
          className="gap-2"
        >
          <RefreshCw className={isFetching ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} />
          Refresh
        </Button>
      </div>

      <section aria-label="Summary" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        <StatCard
          label="People worth a call"
          value={peopleFlagged(flagged)}
          meta={`Across ${plural(flagged.length, 'reason', 'reasons')} to call`}
        />
        <StatCard
          label={largest?.sizeLabel ?? 'Largest conversation'}
          value={
            largest ? (
              <span title={formatRand(largest.size)}>{formatRandCompact(largest.size)}</span>
            ) : (
              '—'
            )
          }
          meta={largest ? largest.title : 'Nothing with a rand figure yet'}
        />
        <StatCard
          label="Applicants waiting"
          value={
            flagged.find((opportunity) => opportunity.id === 'applicants-waiting')?.people ?? 0
          }
          meta="Started an application, not yet a client"
        />
      </section>

      {flagged.length === 0 ? (
        <div className="ds-card px-6 py-10 text-center">
          <h3 className="text-base font-medium text-gray-900">Nothing flagged</h3>
          <p className="mx-auto mt-1 max-w-md text-sm text-gray-500">
            {adviser === ALL_ADVISERS
              ? 'No client record gives a reason to call right now. As policies and profiles are captured, this fills in.'
              : 'None of this adviser’s clients are flagged right now.'}
          </p>
        </div>
      ) : (
        <ul className="list-none space-y-3 p-0" aria-label="Reasons to call">
          {flagged.map((opportunity) => (
            <OpportunityRow
              key={opportunity.id}
              opportunity={opportunity}
              open={open === opportunity.id}
              onToggle={() => setOpenId(open === opportunity.id ? null : opportunity.id)}
            />
          ))}
        </ul>
      )}

      <p className="flex items-start gap-2 text-xs text-gray-500">
        <Info className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>
          Each list is a screen over what has been captured on the platform, not a needs analysis. A
          policy held elsewhere that was never captured shows as missing, so the first step is
          usually to ask. One person can appear on more than one list.
        </span>
      </p>
    </div>
  );
}
