/**
 * What a client is sent of their own needs analysis.
 *
 * Beside its results an analysis keeps how the adviser got there: why a figure
 * was changed and by whom, notes on the file, and the points still to check.
 * The portal shows none of that and Vasco does not tell it
 * (`vasco-client-view.ts`), but every read sent the client's browser the whole
 * record, and the overview sent it the drafts that nobody had published.
 *
 * Staff who may open the analysis get it as it is stored.
 */
import { canHoldClientBook, type ClientAccessCaller } from './client-access.ts';

type Row = Record<string, unknown>;

/** The fields in which an analysis keeps what the adviser changed. */
const CHANGES = new Set(['adjustments', 'advisorOverride', 'adviserAdjustments']);

/** Within those: the figures may go out (the portal uses some), the why may not. */
const WHY = new Set([
  'reason',
  'notes',
  'adviserNotes',
  'classification',
  'overriddenBy',
  'overriddenAt',
]);

/** Written for the adviser, wherever they stand. */
const PRACTICE_ONLY = new Set(['advisoryNotes', 'adviserComment']);

function withoutTheWhy(value: unknown, inChanges = false): unknown {
  if (Array.isArray(value)) return value.map((item) => withoutTheWhy(item, inChanges));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([field]) => !PRACTICE_ONLY.has(field) && !(inChanges && WHY.has(field)))
      .map(([field, held]) => [field, withoutTheWhy(held, inChanges || CHANGES.has(field))]),
  );
}

/**
 * Without the recommendations the adviser left out. They choose what goes into
 * the client's report, and the record keeps what they decided against.
 */
export function withoutLeftOut<T extends { recommendations?: unknown }>(analysis: T): T {
  const { recommendations } = analysis;
  if (!Array.isArray(recommendations)) return analysis;
  const kept = recommendations.filter((item) => (item as Row | null)?.status !== 'rejected');
  return { ...analysis, recommendations: kept };
}

/** A published analysis as this caller may read it; null while it is not published. */
export function publishedAnalysisFor(caller: ClientAccessCaller, analysis: unknown): unknown {
  if (!analysis || canHoldClientBook(caller.role)) return analysis ?? null;
  const row = analysis as Row;
  if (row.status !== 'published') return null;
  const shown = withoutTheWhy(withoutLeftOut(row)) as Row;
  // The notes the client reads stand beside the results. The investment
  // analysis keeps the adviser's own among the answers, and shows them nowhere.
  const inputs = shown.inputs as Row | undefined;
  if (inputs && typeof inputs === 'object') delete inputs.adviserNotes;
  return shown;
}

/** A draft as this caller may know of it: a client learns that there is one, and since when. */
export function draftAnalysisFor(caller: ClientAccessCaller, draft: unknown): unknown {
  if (!draft || canHoldClientBook(caller.role)) return draft ?? null;
  const { createdAt, updatedAt } = draft as Row;
  return { createdAt, updatedAt };
}
