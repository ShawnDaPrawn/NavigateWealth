/**
 * Product management → Fund library: every fund policies can hold, once each,
 * with its ISIN and the return, cost and asset mix from its latest fact sheet.
 * A fact sheet older than six months reads "out of date". Under each sheet,
 * what the monthly check last did; a fund it held back or could not read is
 * counted in the toolbar ("1 to check") and its note is in the fund's form.
 *
 * Policies pick their funds from here (slice 4b), and the schedule reads the
 * look-through mix and the weighted cost from these figures.
 * See docs/architecture/fund-library.md.
 */
import { useMemo, useState } from 'react';
import { Landmark, Plus } from 'lucide-react';

import { Button } from '../../../../ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../ui/table';
import { DsButton, ErrorState, useBreadcrumbTrail } from '../../../layout/page';
import { isFactSheetStale, type Fund, type FundInput } from '@/shared/funds/fund';
import { FundFormDialog } from './FundFormDialog';
import { needsLook } from './fundFormat';
import { FundRow } from './FundRow';
import { useFundDrafts } from './useFundDrafts';
import { searchFunds } from './fundSearch';
import { useShowMore } from './ShowMore';
import { useFundLibrary } from './useFundLibrary';
import { useFundPlatforms } from './useFundPlatforms';

interface FundLibraryTabProps {
  /** Opens the figures waiting for approval. */
  onOpenUpdate: () => void;
  /** Opens the choice of funds the public page lists. */
  onOpenWebsite: () => void;
  /** Opens adding a platform's fund list. */
  onOpenPlatform: () => void;
}

export function FundLibraryTab({
  onOpenUpdate,
  onOpenWebsite,
  onOpenPlatform,
}: FundLibraryTabProps) {
  useBreadcrumbTrail([{ label: 'Fund library' }]);
  const { funds, policyCounts, isLoading, error, refetch, save, isSaving } = useFundLibrary();
  const { drafts } = useFundDrafts();
  const { byFund: platforms } = useFundPlatforms();
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<Fund | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const active = useMemo(() => funds.filter((f) => !f.archived), [funds]);
  const archivedCount = funds.length - active.length;
  const shown = useMemo(
    () => searchFunds(showArchived ? funds : active, search),
    [funds, active, showArchived, search],
  );
  const { visible, more } = useShowMore(shown, `${search}|${showArchived}`);
  const staleCount = active.filter((f) => isFactSheetStale(f.factSheetDate)).length;
  const toCheckCount = active.filter((f) => needsLook(f.factSheetCheck)).length;

  const open = (fund: Fund | null) => {
    setEditing(fund);
    setDialogOpen(true);
  };

  const handleSave = async (input: FundInput, archived: boolean) => {
    await save({ id: editing?.id, input, archived });
    setDialogOpen(false);
  };

  if (error) {
    return (
      <ErrorState
        title="Unable to load the fund library"
        onRetry={() => void refetch()}
        details={(error as Error).message}
      />
    );
  }

  return (
    <div className="space-y-4">
      {!isLoading && funds.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-nw-line bg-white px-6 py-14 text-center">
          <Landmark className="h-8 w-8 text-nw-text-3" aria-hidden="true" />
          <h2 className="text-base font-semibold text-nw-ink">No funds in the library yet</h2>
          <p className="max-w-md text-sm text-nw-text-3">
            Add the funds your clients&rsquo; policies hold, with the asset mix and cost from each
            fund&rsquo;s fact sheet. Policies pick their funds from this list.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={() => open(null)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add fund
            </Button>
            <Button variant="outline" onClick={onOpenPlatform}>
              Add a platform list
            </Button>
          </div>
        </div>
      ) : (
        <section className="ds-card overflow-hidden">
          <div className="ds-toolbar">
            <input
              className="ds-input w-full md:w-80"
              placeholder="Search by name, manager or ISIN"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search funds"
            />
            <span className="grow" />
            <span className="ds-meta tabular-nums">
              {isLoading
                ? 'Funds'
                : `${active.length} ${active.length === 1 ? 'fund' : 'funds'}${
                    staleCount > 0 ? ` · ${staleCount} out of date` : ''
                  }${toCheckCount > 0 ? ` · ${toCheckCount} to check` : ''}`}
            </span>
            {archivedCount > 0 && (
              <DsButton size="sm" variant="ghost" onClick={() => setShowArchived((v) => !v)}>
                {showArchived ? 'Hide archived' : `Show archived (${archivedCount})`}
              </DsButton>
            )}
            <DsButton size="sm" onClick={() => open(null)}>
              Add fund
            </DsButton>
            <DsButton size="sm" onClick={onOpenPlatform}>
              Add a platform list
            </DsButton>
            <DsButton size="sm" onClick={onOpenWebsite}>
              Website
            </DsButton>
            <DsButton size="sm" variant="primary" onClick={onOpenUpdate}>
              {drafts.length > 0 ? `Monthly update (${drafts.length})` : 'Monthly update'}
            </DsButton>
          </div>

          <div className="overflow-x-auto">
            <Table className="max-md:block md:min-w-[980px]">
              <TableHeader className="max-md:hidden">
                <TableRow>
                  <TableHead>Fund</TableHead>
                  <TableHead className="w-[84px] text-right">1 year</TableHead>
                  <TableHead className="w-[96px] text-right">Annual cost</TableHead>
                  <TableHead className="w-[190px]">Asset mix</TableHead>
                  <TableHead className="w-[150px]">Latest fact sheet</TableHead>
                  <TableHead className="w-[72px] text-right">Policies</TableHead>
                  <TableHead className="w-[72px]">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="max-md:block">
                {isLoading ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-24 text-center text-nw-text-3">
                      Loading the fund library…
                    </TableCell>
                  </TableRow>
                ) : shown.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-24 text-center text-nw-text-3">
                      No funds match your search.
                    </TableCell>
                  </TableRow>
                ) : (
                  visible.map((fund) => (
                    <FundRow
                      key={fund.id}
                      fund={fund}
                      policies={policyCounts ? (policyCounts[fund.id] ?? 0) : null}
                      platforms={platforms.get(fund.id)}
                      onEdit={open}
                    />
                  ))
                )}
              </TableBody>
            </Table>
          </div>
          {more}
        </section>
      )}

      <FundFormDialog
        open={dialogOpen}
        fund={editing}
        isSaving={isSaving}
        onClose={() => setDialogOpen(false)}
        onSave={handleSave}
      />
    </div>
  );
}
