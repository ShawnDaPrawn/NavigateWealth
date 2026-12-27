/**
 * The funds: a table on a wide screen, a card for each fund on a phone. One
 * markup for both; the roles are written out because a browser drops a
 * table's own once its rows are laid out as cards.
 */
import { useState } from 'react';
import type { PublicFund } from '../../shared/funds/website';
import { FundMark } from './FundMark';
import {
  feeText,
  firstDirection,
  fundDetail,
  hasFigures,
  returnText,
  sheetMonth,
  type FundSort,
  type FundSortKey,
} from './fundsModel';

/** Cards a phone shows before "Show more funds". */
export const PHONE_FIRST = 10;
/** Rows drawn at a time: the list may run to thousands. */
export const ROWS_STEP = 50;

function SortHeading({
  label,
  column,
  sort,
  onSort,
}: {
  label: string;
  column: FundSortKey;
  sort: FundSort | null;
  onSort: (sort: FundSort) => void;
}) {
  const on = sort?.key === column;
  return (
    <th
      scope="col"
      role="columnheader"
      className={column === 'name' ? undefined : 'nwfn-num'}
      aria-sort={on ? (sort.up ? 'ascending' : 'descending') : 'none'}
    >
      <button
        type="button"
        onClick={() => onSort({ key: column, up: on ? !sort.up : firstDirection(column) })}
      >
        {label} <span aria-hidden="true">{on ? (sort.up ? '↑' : '↓') : '↕'}</span>
      </button>
    </th>
  );
}

function FundFigures({ fund }: { fund: PublicFund }) {
  return (
    <>
      <td role="cell" className="nwfn-num" data-label="1 year">
        {returnText(fund.y1)}
      </td>
      <td role="cell" className="nwfn-num" data-label="3 years">
        {returnText(fund.y3)}
      </td>
      <td
        role="cell"
        className="nwfn-num"
        data-label={fund.since ? `From ${fund.since}` : 'Inception'}
      >
        {returnText(fund.si)}
        {fund.since && fund.si !== null && <span className="nwfn-since">from {fund.since}</span>}
      </td>
      <td role="cell" className="nwfn-num" data-label="Fee">
        {feeText(fund.annualFee)}
      </td>
    </>
  );
}

interface FundRowProps {
  fund: PublicFund;
  late: boolean;
  /** Whether the table has figure columns. */
  figures: boolean;
}

function FundRow({ fund, late, figures }: FundRowProps) {
  const month = fund.sheetDate && sheetMonth(fund.sheetDate);
  const detail = fundDetail(fund);
  return (
    <tr role="row" data-late={late || undefined} data-bare={!hasFigures(fund) || undefined}>
      <td role="cell" className="nwfn-c-mark">
        <FundMark manager={fund.manager} />
      </td>
      <th scope="row" role="rowheader" className="nwfn-c-name">
        <span className="nwfn-name">{fund.name}</span>
        {detail && <span className="nwfn-detail">{detail}</span>}
      </th>
      {figures && <FundFigures fund={fund} />}
      <td role="cell" className="nwfn-c-sheet">
        {fund.sheetUrl && (
          <a
            className="nwfn-sheet"
            href={fund.sheetUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Fact sheet for ${fund.name}${month ? `, ${month}` : ''} (opens in a new tab)`}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M8 2v8M4.8 7 8 10.2 11.2 7M2.5 13.5h11" />
            </svg>
            <span>
              {month && <span className="nwfn-phone-only">Fact sheet, </span>}
              {month ?? 'Fact sheet'}
            </span>
          </a>
        )}
      </td>
    </tr>
  );
}

interface FundsTableProps {
  funds: readonly PublicFund[];
  /** Whether any fund on the page has figures; the columns are left out until one does. */
  figures: boolean;
  sort: FundSort | null;
  onSort: (sort: FundSort) => void;
}

export function FundsTable({ funds, figures, sort, onSort }: FundsTableProps) {
  const first = { funds, opened: false, count: ROWS_STEP };
  const [asked, setAsked] = useState(first);
  // Another filter or order is another list, and starts from its top.
  const { opened, count } = asked.funds === funds ? asked : first;
  const more = funds.length > count;
  const heading = { sort, onSort };
  return (
    <>
      <div className="nwfn-frame">
        <table role="table" className="nwfn-table" aria-label="Funds">
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">
                Asset manager
              </th>
              <SortHeading label="Fund" column="name" {...heading} />
              {figures && (
                <>
                  <SortHeading label="1 year" column="y1" {...heading} />
                  <SortHeading label="3 years" column="y3" {...heading} />
                  <SortHeading label="Since inception" column="si" {...heading} />
                  <SortHeading label="Annual fee" column="annualFee" {...heading} />
                </>
              )}
              <th scope="col" role="columnheader" className="nwfn-num">
                Fact sheet
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {funds.slice(0, count).map((fund, index) => (
              <FundRow
                key={fund.id}
                fund={fund}
                late={!opened && index >= PHONE_FIRST}
                figures={figures}
              />
            ))}
          </tbody>
        </table>
      </div>
      {(more || (!opened && funds.length > PHONE_FIRST)) && (
        <button
          type="button"
          className="nw-outline nwfn-more"
          // On a wide screen every row drawn is already on show.
          data-phone={!more || undefined}
          onClick={() =>
            setAsked({ funds, opened: true, count: opened || more ? count + ROWS_STEP : count })
          }
        >
          Show more funds
        </button>
      )}
    </>
  );
}
