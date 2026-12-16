/**
 * What a provider's page says about each product it offers (design
 * PM-Provider, "Products and how their data arrives"): how many policies the
 * firm holds, where their data last came from, when it comes, and when it
 * last arrived.
 *
 * Where data came from is read from the upload history the server keeps per
 * provider and product (`history:{providerId}:{categoryId}:*`): the portal
 * agent names its entries "Provider portal extraction", an outside agent
 * sending rows through the portfolio API names its "Portfolio update via
 * API (…)", and anything else is a spreadsheet someone uploaded. No portal
 * run is scheduled yet (runs are started by hand), so the page says so rather
 * than showing a schedule.
 */
import type { PortfolioCatalogueEntry } from '@/shared/integrations/portfolio-table';
import { structureName } from './productStructures';
import { isPortalAutomationCategory } from './types';

/** One entry of a provider's upload history, as `GET integrations/history` returns it. */
export interface ProviderHistoryEntry {
  fileName?: string;
  status: string;
  uploadedAt: string;
}

export type DataSource = 'portal' | 'agent' | 'spreadsheet' | 'none';

export interface ProviderProductRow {
  categoryId: string;
  label: string;
  /** Policies the firm holds for this provider and product; null when unknown. */
  policies: number | null;
  /** Where the data last came from; null while the history is unknown. */
  source: DataSource | null;
  /** When the data comes, in words. */
  when: string;
  /** The last time data arrived (ISO), or null. */
  lastArrived: string | null;
  /** The last attempt failed after the last success. */
  lastFailed: boolean;
}

const PORTAL_ENTRY = 'Provider portal extraction';
const AGENT_ENTRY = /^Portfolio update via API/;

export function sourceOfEntry(entry: Pick<ProviderHistoryEntry, 'fileName'>): DataSource {
  const name = entry.fileName ?? '';
  if (name === PORTAL_ENTRY) return 'portal';
  if (AGENT_ENTRY.test(name)) return 'agent';
  return 'spreadsheet';
}

export const SOURCE_LABELS: Record<DataSource, string> = {
  portal: 'Portal agent',
  agent: 'Outside agent',
  spreadsheet: 'Spreadsheet',
  none: 'Not set up',
};

const WHEN: Record<DataSource, string> = {
  portal: 'When a run is started',
  agent: 'When the agent sends it',
  spreadsheet: 'When uploaded',
  none: '–',
};

function newestFirst(history: ProviderHistoryEntry[]): ProviderHistoryEntry[] {
  return [...history]
    .filter((entry) => !Number.isNaN(new Date(entry.uploadedAt).getTime()))
    .sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());
}

/** The products among what a provider lists: groups such as Retirement are not products. */
export function productIdsOf(categoryIds: string[]): string[] {
  return [...new Set(categoryIds)].filter(isPortalAutomationCategory);
}

/**
 * One row per product the provider offers, in the order the provider lists
 * them. A group a provider lists (Retirement, Investments) is not a product
 * of its own and has no row.
 */
export function providerProductRows({
  categoryIds,
  catalogue,
  history,
}: {
  categoryIds: string[];
  /** The provider's entry in the portfolio catalogue, if it loaded. */
  catalogue: PortfolioCatalogueEntry | null;
  /** Upload history per product; a product missing here is not known yet (loading or failed). */
  history: Record<string, ProviderHistoryEntry[] | undefined>;
}): ProviderProductRow[] {
  return productIdsOf(categoryIds).map((categoryId) => {
    const counted = catalogue?.categories.find((c) => c.categoryId === categoryId);
    const known = history[categoryId];
    const entries = newestFirst(known ?? []);
    const success = entries.find((entry) => entry.status === 'success');
    const latest = success ?? entries[0];
    const source: DataSource | null = !known ? null : latest ? sourceOfEntry(latest) : 'none';
    return {
      categoryId,
      label: structureName(categoryId),
      policies: catalogue ? (counted?.policyCount ?? 0) : null,
      source,
      when: source ? WHEN[source] : '–',
      lastArrived: success?.uploadedAt ?? null,
      lastFailed: !!entries[0] && entries[0].status !== 'success',
    };
  });
}

/** "6 products, 130 policies": the page's line under the provider's name. */
export function providerSummary(rows: ProviderProductRow[]): string {
  const products = rows.length;
  const productText = `${products} ${products === 1 ? 'product' : 'products'}`;
  if (rows.some((row) => row.policies === null)) return productText;
  const policies = rows.reduce((sum, row) => sum + (row.policies ?? 0), 0);
  return `${productText}, ${policies} ${policies === 1 ? 'policy' : 'policies'}`;
}

/** "Today, 06:12", "Yesterday, 18:40" or "1 Oct 2026". */
export function arrivedText(iso: string | null, now = new Date()): string {
  if (!iso) return '–';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '–';
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(now) - day(date)) / 86_400_000);
  const time = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** The provider whose page is open (`?tab=providers&provider=…`), if any. */
export function openProviderId(params: URLSearchParams): string | null {
  const id = params.get('provider');
  return id && id.trim() ? id : null;
}
