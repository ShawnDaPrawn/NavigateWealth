/**
 * The client report's page on the funds inside the client's policies: what
 * each policy holds, how each fund did, and where the money is invested
 * looking through the funds.
 *
 * The holdings are the policies' own fund tables (`fund_table` fields, read
 * with `parseFundHoldings`). Returns, asset mix and cost come from the fund
 * library, which the download fetches at the moment of the click, so a new
 * fact sheet shows in the next report. A fund the library does not hold is
 * listed with no figures; if the library cannot be reached the page says so.
 */
import {
  ASSET_CLASSES,
  ASSET_CLASS_LABEL,
  type Fund,
  type ReturnPeriod,
} from '@/shared/funds/fund';
import {
  combineHoldings,
  isFundHoldings,
  lookThrough,
  parseFundHoldings,
} from '@/shared/funds/holdings';
import { formatCurrencyWhole } from '@/utils/currencyFormatter';
import type { ProductHolding } from '../../pages/portfolio/api';
import { formatDay } from '../home/homePlan';
import type { Bar, Block, Cell, OverviewForReport, ReportPage, Table } from './reportTypes';

export const FUNDS_SECTION = 'Your funds';

const money = (n: number) => formatCurrencyWhole(n);
const DASH: Cell = { text: '–', tone: 'muted' };
/** The returns a policy's table shows: 1, 3 and 5 years. A sheet seldom gives 10. */
const SHOWN: ReturnPeriod[] = ['y1', 'y3', 'y5'];
const SHOWN_LABEL: Record<ReturnPeriod, string> = {
  y1: '1 year',
  y3: '3 years',
  y5: '5 years',
  y10: '10 years',
  si: 'Since inception',
};

type Policy = NonNullable<OverviewForReport['policiesByCategory'][string]>[number];

/** Every policy, and the fund tables it holds. */
function policiesWithFunds(overview: OverviewForReport) {
  return Object.values(overview.policiesByCategory)
    .flatMap((list) => list ?? [])
    .map((policy) => ({
      policy,
      tables: Object.values(policy.data ?? {}).filter(
        (value) => isFundHoldings(value) && parseFundHoldings(value).holdings.length > 0,
      ),
    }))
    .filter((p) => p.tables.length > 0);
}

/** The library ids of every fund the client's policies hold, for the download to fetch. */
export function heldFundIds(overview: OverviewForReport): string[] {
  const ids = policiesWithFunds(overview).flatMap(({ tables }) =>
    tables.flatMap((value) => parseFundHoldings(value).holdings.map((h) => h.fundId)),
  );
  return [...new Set(ids.filter((id): id is string => !!id))].sort();
}

function policyName(policy: Policy, byId: Map<string, ProductHolding>): string {
  const holding = byId.get(policy.id);
  const product = holding?.product && holding.product !== 'Product' ? holding.product : '';
  return [policy.providerName || holding?.provider || 'Policy', product].filter(Boolean).join(' ');
}

function returnCell(fund: Fund | undefined, period: ReturnPeriod): Cell {
  const value = fund?.returns[period];
  if (value === null || value === undefined) return DASH;
  return { text: `${value.toFixed(1)}%`, tone: value < 0 ? 'short' : undefined };
}

function fundTable(
  value: unknown,
  title: string,
  library: ReadonlyMap<string, Fund> | null,
): Table {
  const { asAt, holdings } = parseFundHoldings(value);
  const total = holdings.reduce((sum, h) => sum + (h.value ?? 0), 0);
  const sorted = [...holdings].sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  return {
    title,
    caption: asAt ? `Values at ${formatDay(asAt)}` : '',
    columns: [
      { label: 'Fund', width: 0.4 },
      { label: 'Value', width: 0.18, align: 'right' },
      ...SHOWN.map((p) => ({ label: SHOWN_LABEL[p], width: 0.14, align: 'right' as const })),
    ],
    rows: sorted.map((h) => {
      const fund = h.fundId && library ? library.get(h.fundId) : undefined;
      return [
        { text: fund?.name ?? h.name, sub: fund?.asisaCategory ?? undefined },
        h.value !== null ? { text: money(h.value) } : DASH,
        ...SHOWN.map((p) => returnCell(fund, p)),
      ];
    }),
    foot:
      total > 0
        ? [[{ text: 'Total' }, { text: money(total) }, ...SHOWN.map(() => ({ text: '' }))]]
        : [],
  };
}

/** The earliest and latest fact sheet dates among the funds the library gave. */
export function factSheetRange(ids: string[], library: ReadonlyMap<string, Fund> | null): string {
  const dates = ids
    .map((id) => library?.get(id)?.factSheetDate)
    .filter((d): d is string => !!d)
    .sort();
  if (dates.length === 0) return 'Not recorded';
  const first = formatDay(dates[0]);
  const last = formatDay(dates[dates.length - 1]);
  return first === last ? first : `${first} to ${last}`;
}

/**
 * The funds page, or null when no policy records its funds. `library` is the
 * funds the download fetched by id; null when the library could not be reached.
 */
export function fundsPage(
  overview: OverviewForReport,
  holdings: ProductHolding[],
  library: ReadonlyMap<string, Fund> | null,
): ReportPage | null {
  const policies = policiesWithFunds(overview);
  if (policies.length === 0) return null;
  const byId = new Map(holdings.map((h) => [h.id, h]));
  const blocks: Block[] = [];

  if (library) {
    const combined = combineHoldings(policies.map((p) => p.tables));
    const look = lookThrough(combined.holdings, library);
    if (look && look.coverage > 0) {
      const bars: Bar[] = ASSET_CLASSES.filter((key) => (look.mix[key] ?? 0) > 0).map((key) => ({
        label: ASSET_CLASS_LABEL[key],
        value: look.mix[key] ?? 0,
        text: `${Math.round(look.mix[key] ?? 0)}%`,
      }));
      const facts = [
        look.offshore !== null ? `${Math.round(look.offshore)}% offshore` : '',
        look.annualCost !== null ? `costs ${look.annualCost.toFixed(2)}% a year on average` : '',
      ].filter(Boolean);
      blocks.push({
        kind: 'bars',
        heading: 'Where your money is invested',
        caption:
          look.coverage < 99.5
            ? `Across the funds that make up ${Math.round(look.coverage)}% of the value; the rest are not in the fund library`
            : `Across every fund in your policies${facts.length ? `: ${facts.join(', ')}` : ''}`,
        bars,
      });
    }
  }

  for (const { policy, tables } of policies) {
    const title = policyName(policy, byId);
    for (const value of tables)
      blocks.push({ kind: 'table', table: fundTable(value, title, library) });
  }

  blocks.push({
    kind: 'notes',
    notes: library
      ? [
          `Returns are after fees, from each fund's latest fact sheet (${factSheetRange(heldFundIds(overview), library)}). Returns over 3 and 5 years are a year on average.`,
          'Past returns do not predict future returns. A fund with a dash has no figure in the fund library.',
        ]
      : [
          'The fund library could not be reached when this report was made, so the returns and the asset mix are left out. Download the report again to include them.',
        ],
  });

  return {
    title: FUNDS_SECTION,
    lead: 'The funds your policies hold, how each has done, and where your money is invested.',
    blocks,
  };
}
