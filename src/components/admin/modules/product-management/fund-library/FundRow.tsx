/**
 * One fund in the library's list: a table row, and on a phone a card with the
 * same cells, each labelled by its column (`data-label`).
 */
import { isFactSheetStale, type Fund } from '@/shared/funds/fund';
import { TableCell, TableRow } from '../../../../ui/table';
import { DsButton } from '../../../layout/page';
import { FundMixBar, ManagerMark } from './FundMarks';
import { checkLabel, costPct, factSheetLabel, fundSubtitle, needsLook, pct } from './fundFormat';
import { CELL, FIGURE, LABELLED, ROW } from './phoneRow';

function FactSheetCell({ fund }: { fund: Fund }) {
  const stale = isFactSheetStale(fund.factSheetDate);
  const month = factSheetLabel(fund.factSheetDate);
  return (
    <>
      <span className={stale ? 'text-amber-800' : 'text-nw-text-2'}>
        {fund.factSheetUrl ? (
          <a
            href={fund.factSheetUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-nw-line underline-offset-2 hover:decoration-current"
            aria-label={`Fact sheet for ${fund.name}, ${month} (opens in a new tab)`}
          >
            {month}
          </a>
        ) : (
          month
        )}
        {stale && fund.factSheetDate ? ', out of date' : ''}
      </span>
      {fund.factSheetCheck && (
        <div
          className={`text-xs ${needsLook(fund.factSheetCheck) ? 'text-amber-800' : 'text-nw-text-3'}`}
        >
          {checkLabel(fund.factSheetCheck)}
        </div>
      )}
    </>
  );
}

export function FundRow({
  fund,
  policies,
  platforms = [],
  onEdit,
}: {
  fund: Fund;
  /** Policies that hold the fund, or null while the count is not known. */
  policies: number | null;
  /** The platforms that offer it, by name. */
  platforms?: string[];
  onEdit: (fund: Fund) => void;
}) {
  return (
    <TableRow className={`${ROW} ${fund.archived ? 'opacity-60' : ''}`}>
      <TableCell className={`${CELL} whitespace-normal max-md:col-span-3`}>
        <div className="flex items-center gap-4">
          <ManagerMark name={fund.manager} />
          <div className="min-w-0">
            <div className="font-medium text-nw-ink">
              {fund.name}
              {fund.archived && <span className="ds-meta ml-2">Archived</span>}
              {fund.onWebsite && <span className="ds-meta ml-2">On website</span>}
            </div>
            <div className="ds-meta">{fundSubtitle(fund)}</div>
            {fund.isin && (
              <div className="ds-meta tabular-nums">
                {fund.isin}
                {fund.shareClass ? `, class ${fund.shareClass}` : ''}
              </div>
            )}
            {platforms.length > 0 && <div className="ds-meta">On {platforms.join(', ')}</div>}
          </div>
        </div>
      </TableCell>
      <TableCell className={FIGURE} data-label="1 year">
        {pct(fund.returns.y1)}
      </TableCell>
      <TableCell className={FIGURE} data-label="Annual cost">
        {costPct(fund.annualCost)}
      </TableCell>
      <TableCell
        className={`${CELL} ${LABELLED} max-md:order-2 max-md:col-span-3`}
        data-label="Asset mix"
      >
        <FundMixBar fund={fund} />
      </TableCell>
      <TableCell
        className={`${CELL} ${LABELLED} max-md:order-3 max-md:col-span-2`}
        data-label="Latest fact sheet"
      >
        <FactSheetCell fund={fund} />
      </TableCell>
      <TableCell className={`${FIGURE} max-md:order-1`} data-label="Policies">
        {policies ?? '–'}
      </TableCell>
      <TableCell className={`${CELL} max-md:order-4 max-md:self-end`}>
        <div className="flex justify-end">
          <DsButton
            size="sm"
            className="max-md:h-11 max-md:px-5"
            onClick={() => onEdit(fund)}
            aria-label={`Edit ${fund.name}`}
          >
            Edit
          </DsButton>
        </div>
      </TableCell>
    </TableRow>
  );
}
