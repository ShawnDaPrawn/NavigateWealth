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
// a `:latest` pointer that publish sets and `withdrawFromLatest` moves on.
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

/**
 * Until December 2026 a new medical analysis was stored on a template of
 * made-up answers (35 years old, single, four doctor's visits a year, a
 * comprehensive plan at 200%). The adviser's own answers stand beside it under
 * other names, and `currentAge` is always one of them.
 */
const MEDICAL_TEMPLATE = new Set(
  (
    'clientAge maritalStatus dependants totalMonthlyExpenses currentMedicalExpenses ' +
    'discretionarySpending emergencyFundSavings severeCriticalIllnessCover ' +
    'healthNeeds currentPlan preferences'
  ).split(' '),
);

function withoutMedicalTemplate(analysis: Row | null): Row | null {
  if (!isRow(analysis?.inputs) || analysis.inputs.currentAge === undefined) return analysis;
  const entered = Object.entries(analysis.inputs).filter(([name]) => !MEDICAL_TEMPLATE.has(name));
  return { ...analysis, inputs: Object.fromEntries(entered) };
}

async function pointerArea(
  area: NeedsAnalysisArea,
  repo: typeof riskPlanning,
  clientId: string,
): Promise<AreaAnalyses> {
  const [latest, list] = await repo.getMany([`${clientId}:latest`, `${clientId}:list`]);
  const published = isRow(latest) && latest.status === 'published' ? latest : null;
  const saved = Array.isArray(list) ? list.length : published ? 1 : 0;
  return { area, published, saved };
}

/**
 * What stands for a client's risk or retirement plan now: the published
 * analysis, or while none is published the drafts. A draft is on the client's
 * `:list` only, because `:latest` is first written when one is published.
 */
export async function currentAnalyses(
  area: 'risk' | 'retirement',
  clientId: string,
): Promise<Row[]> {
  const repo = area === 'risk' ? riskPlanning : retirement;
  const [latest, list] = await repo.getMany([`${clientId}:latest`, `${clientId}:list`]);
  if (isRow(latest) && latest.status === 'published') return [latest];
  const saved = Array.isArray(list) ? await repo.getMany(list) : [];
  return [latest, ...saved].filter(isRow).filter((row) => row.status === 'draft');
}

/**
 * Stop `:latest` serving a risk or retirement analysis that is being
 * unpublished, archived or deleted. Call it BEFORE writing the record, so a
 * retry after a failure still finds the analysis published.
 *
 * The client portal, Vasco and the adviser overview read these two areas only
 * through that pointer, so removing it hides every older analysis that is still
 * published. It moves to the newest of those, and goes only when there is none.
 */
export async function withdrawFromLatest(
  area: 'risk' | 'retirement',
  clientId: string,
  fnaId: string,
): Promise<void> {
  const repo = area === 'risk' ? riskPlanning : retirement;
  const pointer = `${clientId}:latest`;
  const [latest, list] = await repo.getMany([pointer, `${clientId}:list`]);
  if (!isRow(latest) || latest.id !== fnaId) return;

  const others = Array.isArray(list) ? list.filter((id) => id !== fnaId) : [];
  const next = latestPublished(await repo.getMany(others));
  if (next) await repo.put(pointer, next);
  else await repo.remove(pointer);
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
  const byArea = Object.fromEntries(
    areas.map((entry) => [entry.area, entry]),
  ) as ClientNeedsAnalyses;
  byArea.medical.published = withoutMedicalTemplate(byArea.medical.published);
  return byArea;
}

/** Every analysis the practice has saved, drafts included, with its area. */
export async function listNeedsAnalyses(
  reason: string,
): Promise<Array<{ area: NeedsAnalysisArea; row: Row }>> {
  const stores = { risk: riskPlanning, medical, retirement, investment, tax, estate };
  const areas = await Promise.all(
    NEEDS_ANALYSIS_AREAS.map(async (area) => {
      const rows: Array<{ key: string; value: unknown }> = await stores[area].listWithKeys(reason);
      // `:latest` is a copy of a published analysis, `:list` an array of ids.
      return rows.flatMap(({ key, value }) =>
        isRow(value) && !key.endsWith(':latest') ? [{ area, row: value }] : [],
      );
    }),
  );
  return areas.flat();
}
