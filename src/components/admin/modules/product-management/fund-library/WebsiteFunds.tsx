/**
 * Which funds the public "Our Funds" page lists. Tick the funds, then save;
 * the figures shown are the ones the page will show. A fund with no asset
 * manager cannot be ticked. One with no full set of figures is listed without
 * them, and says what they need. Only a super admin
 * can save; another admin sees the same list without the boxes.
 *
 * See docs/architecture/fund-library.md, "The website".
 */
import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { Fund } from '@/shared/funds/fund';
import { figureGaps, websiteGaps, type WebsiteAnswer } from '@/shared/funds/website';
import { fundsApi } from '@/utils/funds/fundsApi';
import { useUnfinishedWork } from '../../../../shared/unsaved-changes';
import { Checkbox } from '../../../../ui/checkbox';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../ui/table';
import { DsButton, ErrorState, Notice, PageHeader, useBreadcrumbTrail } from '../../../layout/page';
import { useCurrentUserPermissions } from '../../personnel';
import { productKeys } from '../hooks/queryKeys';
import { BackLink } from './BackLink';
import { ManagerMark } from './FundMarks';
import { costPct, factSheetLabel, fundSubtitle, pct } from './fundFormat';
import { CELL, FIGURE, ROW } from './phoneRow';
import { Refusals } from './Refusals';
import { searchFunds } from './fundSearch';
import { useShowMore } from './ShowMore';
import { useFundLibrary } from './useFundLibrary';

const fundsText = (n: number) => `${n} ${n === 1 ? 'fund' : 'funds'}`;

function WebsiteRow({
  fund,
  ticked,
  onToggle,
  saving,
}: {
  fund: Fund;
  ticked: boolean;
  /** Absent for an admin who may only look. */
  onToggle?: () => void;
  /** While a save runs, a change would be neither in it nor kept after it. */
  saving: boolean;
}) {
  const gaps = websiteGaps(fund);
  const missing = figureGaps(fund);
  const boxId = `website-${fund.id}`;
  return (
    <TableRow className={ROW}>
      <TableCell className={`${CELL} whitespace-normal max-md:col-span-3`}>
        <div className="flex items-center gap-4">
          {onToggle && (
            <label
              htmlFor={boxId}
              className="-m-3 flex h-11 w-11 shrink-0 items-center justify-center"
            >
              <Checkbox
                id={boxId}
                checked={ticked}
                // One that is on already can always come off.
                disabled={saving || (gaps.length > 0 && !ticked)}
                onCheckedChange={onToggle}
                aria-label={`Show ${fund.name} on the website`}
              />
            </label>
          )}
          <ManagerMark name={fund.manager} />
          <div className="min-w-0">
            <div className="font-medium text-nw-ink">{fund.name}</div>
            <div className="ds-meta">
              {fundSubtitle(fund)}
              {!onToggle && ticked ? ', on website' : ''}
            </div>
            {gaps.length > 0 && (
              <div className="text-xs text-amber-800">Needs {gaps.join(', ')}</div>
            )}
            {gaps.length === 0 && missing.length > 0 && (
              <div className="ds-meta">No figures on the page until: {missing.join(', ')}</div>
            )}
          </div>
        </div>
      </TableCell>
      <TableCell className={FIGURE} data-label="1 year">
        {pct(fund.returns.y1)}
      </TableCell>
      <TableCell className={FIGURE} data-label="3 years">
        {pct(fund.returns.y3)}
      </TableCell>
      <TableCell className={FIGURE} data-label="Since inception">
        {pct(fund.returns.si)}
      </TableCell>
      <TableCell className={FIGURE} data-label="Annual cost">
        {costPct(fund.annualCost)}
      </TableCell>
      <TableCell className={`${FIGURE} max-md:col-span-2`} data-label="Fact sheet">
        {factSheetLabel(fund.factSheetDate)}
      </TableCell>
    </TableRow>
  );
}

export function WebsiteFunds({ onBack }: { onBack: () => void }) {
  useBreadcrumbTrail([{ label: 'Fund library', onClick: onBack }, { label: 'Website' }]);
  const { isSuperAdmin } = useCurrentUserPermissions();
  const { funds: all, isLoading, error, refetch } = useFundLibrary();
  const queryClient = useQueryClient();
  /**
   * What each changed box should come to, not that it changed: a save that
   * stops halfway has put some funds on already, and those must stay ticked.
   */
  const [wanted, setWanted] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [search, setSearch] = useState('');
  const [answer, setAnswer] = useState<WebsiteAnswer | null>(null);

  const funds = useMemo(() => all.filter((f) => !f.archived), [all]);
  const ticked = (fund: Fund) => wanted.get(fund.id) ?? fund.onWebsite;
  const add = funds.filter((f) => !f.onWebsite && ticked(f)).map((f) => f.id);
  const remove = funds.filter((f) => f.onWebsite && !ticked(f)).map((f) => f.id);
  const changes = add.length + remove.length;
  const found = useMemo(() => searchFunds(funds, search), [funds, search]);
  const { visible, more } = useShowMore(found, search);
  const untickedReady = found.filter((f) => !ticked(f) && websiteGaps(f).length === 0);

  const save = useMutation({
    mutationFn: fundsApi.setWebsite,
    onSuccess: (result) => {
      setAnswer(result);
      setWanted(new Map());
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: productKeys.funds() }),
  });

  const { leave, leaveDialog } = useUnfinishedWork({
    unfinished: changes > 0 && !save.isPending,
    message:
      'The funds you ticked or unticked are not saved. To put the changes on the website, stay and press Save.',
  });

  const want = (ids: string[], on: boolean) => {
    setAnswer(null);
    setWanted((current) => new Map([...current, ...ids.map((id) => [id, on] as const)]));
  };

  if (error) {
    return (
      <>
        <ErrorState
          title="Unable to load the fund library"
          onRetry={() => void refetch()}
          details={(error as Error).message}
        />
        {leaveDialog}
      </>
    );
  }

  // A fund that has since lost something the page needs is not shown there.
  const count = funds.filter((f) => ticked(f) && websiteGaps(f).length === 0).length;
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <BackLink label="Fund library" onClick={() => leave(onBack)} />
        <PageHeader
          title="Website"
          description={
            isLoading ? 'Loading funds' : `${count} of ${fundsText(funds.length)} on Our Funds`
          }
          actions={
            <>
              <a
                href="/our-funds"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-nw-ink underline decoration-nw-line underline-offset-4 hover:decoration-current md:min-h-10"
              >
                Open page
              </a>
              {isSuperAdmin && untickedReady.length > 0 && (
                <DsButton
                  disabled={save.isPending}
                  onClick={() =>
                    want(
                      untickedReady.map((f) => f.id),
                      true,
                    )
                  }
                >
                  {search.trim() ? `Select ${untickedReady.length} found` : 'Select all'}
                </DsButton>
              )}
              {isSuperAdmin && (
                <DsButton
                  variant="primary"
                  disabled={changes === 0 || save.isPending}
                  onClick={() => save.mutate({ add, remove })}
                >
                  {changes === 0
                    ? 'Save'
                    : `Save ${changes} ${changes === 1 ? 'change' : 'changes'}`}
                </DsButton>
              )}
            </>
          }
        />
      </div>

      {save.error && <Notice kind="error" title={(save.error as Error).message} />}
      {answer && answer.added + answer.removed > 0 && (
        <Notice
          title={[
            answer.added > 0 && `${fundsText(answer.added)} added.`,
            answer.removed > 0 && `${fundsText(answer.removed)} removed.`,
          ]
            .filter(Boolean)
            .join(' ')}
        />
      )}
      {answer && (
        <Refusals
          title="Not added"
          refused={answer.refused.map((r) => ({
            key: r.id,
            what: r.fund || 'A fund',
            reason: r.reason,
          }))}
        />
      )}

      {funds.length > 0 && (
        <section className="ds-card overflow-hidden">
          <div className="ds-toolbar">
            <input
              className="ds-input w-full md:w-80"
              placeholder="Search by name, manager or ISIN"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search funds"
            />
          </div>
          <Table className="max-md:block md:min-w-[900px]" aria-label="Funds">
            <TableHeader className="max-md:hidden">
              <TableRow>
                <TableHead>Fund</TableHead>
                <TableHead className="w-[84px] text-right">1 year</TableHead>
                <TableHead className="w-[84px] text-right">3 years</TableHead>
                <TableHead className="w-[132px] text-right">Since inception</TableHead>
                <TableHead className="w-[104px] text-right">Annual cost</TableHead>
                <TableHead className="w-[104px] text-right">Fact sheet</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="max-md:block">
              {visible.map((fund) => (
                <WebsiteRow
                  key={fund.id}
                  fund={fund}
                  ticked={ticked(fund)}
                  onToggle={isSuperAdmin ? () => want([fund.id], !ticked(fund)) : undefined}
                  saving={save.isPending}
                />
              ))}
            </TableBody>
          </Table>
          {found.length === 0 && (
            <p className="px-4 py-8 text-center text-sm text-nw-text-3">
              No funds match your search.
            </p>
          )}
          {more}
        </section>
      )}
      {leaveDialog}
    </div>
  );
}
