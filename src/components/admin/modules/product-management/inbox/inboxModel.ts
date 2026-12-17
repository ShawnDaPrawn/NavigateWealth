/**
 * The Inbox (design PM-Inbox, PM-Review): what arrived from portal runs,
 * spreadsheets and statements read by AI, and the words the list and the review put on it.
 *
 * The server sums each stored sync run into an `InboxItem`
 * (`integrations-inbox-routes.ts`); the review reads the run itself.
 */
import { formatCurrency } from '@/shared/formatting/format';
import { isFundHoldings, parseFundHoldings } from '@/shared/funds/holdings';
import { structureName } from '../productStructures';
import type { StatementFund } from '@/shared/integrations/statement';
import type { IntegrationSyncRow, IntegrationSyncRun } from '../types';

export const INBOX_VIEWS = ['waiting', 'accepted', 'rejected'] as const;
export type InboxView = (typeof INBOX_VIEWS)[number];

/** The Inbox's pages: the three lists, then how well AI reads documents. */
export const INBOX_PAGES = [...INBOX_VIEWS, 'accuracy'] as const;
export type InboxPage = (typeof INBOX_PAGES)[number];

export const INBOX_PAGE_LABELS: Record<InboxPage, string> = {
  waiting: 'Waiting',
  accepted: 'Accepted',
  rejected: 'Rejected',
  accuracy: 'Reading accuracy',
};

export type InboxState = 'waiting' | 'accepted' | 'rejected' | 'no_changes';

export interface InboxItem {
  id: string;
  providerId: string;
  providerName: string;
  categoryId: string;
  fileName: string;
  source: IntegrationSyncRun['source'];
  state: InboxState;
  createdAt: string;
  updatedAt: string;
  totalRows: number;
  /** Changes to matched policies that can still be accepted. */
  ready: number;
  /** Rows no policy could be matched to, or that failed. */
  toCheck: number;
  /** Changes already written to policies. */
  accepted: number;
  rejectedAt?: string;
  /** A statement's policy number as read, and the date it is at. */
  policyNumber?: string;
  statementDate?: string | null;
}

export interface InboxList {
  items: InboxItem[];
  /** More arrived than the view returns; it shows the newest. */
  truncated: boolean;
  waitingCount: number;
  /** Waiting arrivals by provider id, counted over all of them. */
  waitingByProvider: Record<string, number>;
}

const HOW: Record<IntegrationSyncRun['source'], string> = {
  portal: 'Portal agent',
  spreadsheet: 'Spreadsheet',
  portfolio_table: 'Policy book',
  statement: 'Statement upload',
};

export const howText = (source: IntegrationSyncRun['source']) => HOW[source] ?? 'Upload';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "30 Nov 2026" from a YYYY-MM-DD date. */
export const dayText = (date: string) =>
  new Date(`${date}T00:00:00`).toLocaleDateString('en-ZA', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

/**
 * "Portal run" or the file's name, then "38 policies, Living annuity". A
 * statement says which policy it is for, or that none was found.
 */
export function whatArrived(item: InboxItem): { title: string; detail: string } {
  if (item.source === 'statement') {
    const dated = item.statementDate ? `dated ${dayText(item.statementDate)}` : 'no date on it';
    const found = item.ready > 0 || item.accepted > 0 || item.toCheck === 0;
    return found && item.policyNumber
      ? {
          title: `Statement for ${structureName(item.categoryId)} ${item.policyNumber}`,
          detail: `${item.fileName}, ${dated}`,
        }
      : {
          title: `Statement “${item.fileName}”`,
          detail: item.policyNumber
            ? `No ${item.providerName} policy with number ${item.policyNumber}`
            : 'No policy number found on it',
        };
  }
  return {
    title: item.source === 'portal' ? 'Portal run' : item.fileName || 'Spreadsheet',
    detail: `${plural(item.totalRows, 'policy', 'policies')}, ${structureName(item.categoryId)}`,
  };
}

/** The review's title for a run: "Portal run", the file's name, or what a statement is for. */
export function runTitle(run: IntegrationSyncRun): string {
  if (run.source === 'statement') {
    const number = run.rows[0]?.policyNumber;
    return run.rows[0]?.matchStatus === 'matched' && number
      ? `Statement for ${structureName(run.categoryId)} ${number}`
      : `Statement “${run.fileName}”`;
  }
  return run.source === 'portal' ? 'Portal run' : run.fileName;
}

/** "Page 2" where a statement's value was found, or null. */
export function foundOn(run: IntegrationSyncRun, fieldId: string): string | null {
  const page = run.statement?.readings[fieldId]?.page;
  return page ? `Page ${page}` : null;
}

/** "35 ready, 3 to check" — the Result column. */
export function resultText(item: InboxItem): string {
  if (item.state === 'rejected') return 'Rejected';
  const check = item.toCheck > 0 ? `${item.toCheck} to check` : '';
  if (item.state === 'waiting' && item.source === 'statement' && item.ready === 0) {
    return 'Needs a policy';
  }
  if (item.state === 'waiting') return [`${item.ready} ready`, check].filter(Boolean).join(', ');
  if (item.state === 'accepted') {
    return [plural(item.accepted, 'change accepted', 'changes accepted'), check]
      .filter(Boolean)
      .join(', ');
  }
  return ['Nothing changed', check].filter(Boolean).join(', ');
}

/** A change on a matched policy that can still be accepted (the server's rule). */
export const isReady = (row: IntegrationSyncRow) =>
  row.matchStatus === 'matched' &&
  row.diffs.length > 0 &&
  row.publishStatus !== 'published' &&
  row.publishStatus !== 'failed' &&
  row.publishStatus !== 'skipped';

export const needsCheck = (row: IntegrationSyncRow) =>
  row.matchStatus !== 'matched' || row.publishStatus === 'failed';

/** Why a row needs someone to look at it. */
export function checkReason(row: IntegrationSyncRow): string {
  const why =
    row.matchStatus === 'unmatched'
      ? 'No policy with this number'
      : row.matchStatus === 'duplicate'
        ? 'More than one policy has this number'
        : row.matchStatus === 'invalid'
          ? 'Could not be read'
          : 'Could not be written to the policy';
  const detail = row.validationErrors[0];
  return detail ? `${why}: ${detail}` : why;
}

/**
 * A fund table as the review shows it: every fund with its value and share of
 * contributions, so a change to an amount is as visible as a change of fund.
 * "Balanced Fund R120,000.00, 60% of contributions; … (at 30 Nov 2026)".
 */
export function fundHoldingsText(value: unknown): string {
  const { asAt, holdings } = parseFundHoldings(value);
  if (holdings.length === 0) return 'No funds';
  const rows = holdings.map((holding) => {
    const parts = [holding.name || 'Unnamed fund'];
    if (holding.value !== null) parts.push(formatCurrency(holding.value));
    const detail = [parts.join(' ')];
    if (holding.units !== null && holding.units !== undefined) {
      detail.push(`${holding.units.toLocaleString('en-ZA')} units`);
    }
    if (holding.contribution !== null) {
      detail.push(`${holding.contribution.toLocaleString('en-ZA')}% of contributions`);
    }
    return detail.join(', ');
  });
  const text = rows.join('; ');
  return asAt ? `${text} (at ${dayText(asAt)})` : text;
}

/** A field's value as the review shows it. */
export function valueText(value: unknown): string {
  if (value === null || value === undefined || value === '') return '–';
  if (typeof value === 'number') return value.toLocaleString('en-ZA');
  if (isFundHoldings(value)) return fundHoldingsText(value);
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/** How a statement's fund was matched to the fund library, in the review's words. */
export function fundMatchText(fund: StatementFund): string {
  if (fund.match === 'same_name') return 'Same name';
  if (fund.match === 'matched') {
    return `Matched, ${Math.round((fund.matchConfidence ?? 0) * 100)}% sure`;
  }
  return 'Not in the fund library';
}

/** Each fund's share of the funds' total value, in percent; null when values are missing. */
export function fundShares(funds: StatementFund[]): Array<number | null> {
  const total = funds.reduce((sum, fund) => sum + (fund.value ?? 0), 0);
  return funds.map((fund) =>
    fund.value === null || total <= 0 ? null : Math.round((fund.value / total) * 1000) / 10,
  );
}

/** The review's sections: changes to accept, rows to check, and how many already went in. */
export function reviewRows(run: IntegrationSyncRun) {
  return {
    ready: run.rows.filter(isReady),
    toCheck: run.rows.filter(needsCheck),
    accepted: run.rows.filter((row) => row.publishStatus === 'published').length,
    unchanged: run.rows.filter(
      (row) => row.matchStatus === 'matched' && row.diffs.length === 0 && !needsCheck(row),
    ).length,
  };
}

/** The run under review (`?tab=inbox&run=…`), if any. */
export function openRunId(params: URLSearchParams): string | null {
  const id = params.get('run');
  return id && id.trim() ? id : null;
}
