/**
 * Needs analysis repository
 * =========================
 *
 * One reader for "which needs analyses has the practice published for this
 * client, and what do they say". Before this, three readers named their own
 * namespaces and two of them were wrong:
 *
 *   - the portfolio summary (`client-portal-service.ts`),
 *   - Vasco's client record (`vasco-client-record.ts`), and
 *   - the record of advice snapshot (`advice-engine-roa-service-helpers.ts`)
 *
 * read `risk-planning-fna:client:` and `retirement-fna:client:`. Risk planning
 * has never been stored there (production holds no such row), and retirement
 * stopped being stored there. Both are kept as `risk_planning_fna:<fnaId>` and
 * `retirement_fna:<fnaId>`, with a per-client `:list` of ids and a `:latest`
 * pointer to the last published one. The new-style medical analyses
 * (`medical-fna:client_<clientId>_...`) were missed as well. A client with a
 * published risk analysis was told it had "not yet been assessed".
 *
 * The keys below are the ones `GET /fna/batch-status/client/:id` reads, which
 * is what the adviser's overview shows, so the client, Vasco and the adviser
 * now see the same plan.
 *
 * Only a PUBLISHED analysis is returned as content. A draft is the adviser's
 * working copy: it is counted, never shown.
 */

import { createKvRepository } from './kv-repository.ts';

type Row = Record<string, unknown>;

export const NEEDS_ANALYSIS_AREAS = [
  'risk',
  'medical',
  'retirement',
  'investment',
  'tax',
  'estate',
] as const;

export type NeedsAnalysisArea = (typeof NEEDS_ANALYSIS_AREAS)[number];

export interface AreaAnalyses {
  area: NeedsAnalysisArea;
  /** The latest published analysis, or null when none is published. */
  published: Row | null;
  /** How many analyses are saved for the area, drafts included. */
  saved: number;
}

export type ClientNeedsAnalyses = Record<NeedsAnalysisArea, AreaAnalyses>;

// Risk and retirement: records keyed by analysis id, a per-client id list and
// a `:latest` pointer that publish sets and unpublish, archive and delete clear.
const riskPlanning = createKvRepository<Row | string[]>('risk_planning_fna:');
const retirement = createKvRepository<Row | string[]>('retirement_fna:');

// The rest: one row per analysis under the client's id.
const medical = createKvRepository<Row>('medical-fna:client');
const investment = createKvRepository<Row>('investment-ina:client:');
const tax = createKvRepository<Row>('tax-planning-fna:client:');
const estate = createKvRepository<Row>('estate-planning-fna:client:');

const isRow = (value: unknown): value is Row =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const time = (value: unknown): number => {
  const parsed = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) ? parsed : 0;
};

/** The latest published row: newest `publishedAt`, then highest version. */
export function latestPublished(rows: readonly unknown[]): Row | null {
  const published = rows.filter((row): row is Row => isRow(row) && row.status === 'published');
  if (published.length === 0) return null;
  return [...published].sort((a, b) => {
    const byDate = time(b.publishedAt) - time(a.publishedAt);
    if (byDate !== 0) return byDate;
    return Number(b.version ?? 0) - Number(a.version ?? 0);
  })[0];
}

// Withdrawal, archive and deletion clear the pointer. Older publications
// can still be current, including for clients whose pointer was cleared
// before this reader existed. Never restore a withdrawn snapshot on read.
export async function previousRiskPublication(
  clientId: string,
  ids?: string[],
): Promise<Row | null> {
  const list = ids ?? (await riskPlanning.get(`${clientId}:list`));
  if (!Array.isArray(list)) return null;
  const keys = list.filter((id) => typeof id === 'string' && id.length > 0);
  let newest: Row | null = null;
  // mget encodes IDs in the request URL.
  for (let i = 0; i < keys.length; i += 100) {
    const batch = keys.slice(i, i + 100);
    const rows = await riskPlanning.getMany(batch);
    const owned = rows.filter(
      (row, j) => isRow(row) && row.clientId === clientId && row.id === batch[j],
    );
    newest = latestPublished([newest, ...owned]);
  }
  return newest;
}

async function pointerArea(
  area: NeedsAnalysisArea,
  repo: typeof riskPlanning,
  clientId: string,
): Promise<AreaAnalyses> {
  const [latest, list] = await repo.getMany([`${clientId}:latest`, `${clientId}:list`]);
  let published = isRow(latest) && latest.status === 'published' ? latest : null;
  if (area === 'risk' && !latest && Array.isArray(list)) {
    published = await previousRiskPublication(clientId, list);
  }
  const saved = Array.isArray(list) ? list.length : published ? 1 : 0;
  return { area, published, saved };
}

async function prefixArea(
  area: NeedsAnalysisArea,
  reads: Array<Promise<Array<{ value: Row }>>>,
): Promise<AreaAnalyses> {
  const rows = (await Promise.all(reads))
    .flat()
    .map((row) => row.value)
    .filter(isRow);
  return { area, published: latestPublished(rows), saved: rows.length };
}

/** Every planning area for one client: what is published, and how many are saved. */
export async function readNeedsAnalyses(clientId: string): Promise<ClientNeedsAnalyses> {
  const reason = 'needs analyses for one client';
  const areas = await Promise.all([
    pointerArea('risk', riskPlanning, clientId),
    prefixArea('medical', [
      medical.listWithKeys(reason, `:${clientId}:`),
      medical.listWithKeys(reason, `_${clientId}_`),
    ]),
    pointerArea('retirement', retirement, clientId),
    prefixArea('investment', [investment.listWithKeys(reason, `${clientId}:`)]),
    prefixArea('tax', [tax.listWithKeys(reason, `${clientId}:`)]),
    prefixArea('estate', [estate.listWithKeys(reason, `${clientId}:`)]),
  ]);
  return Object.fromEntries(areas.map((entry) => [entry.area, entry])) as ClientNeedsAnalyses;
}
