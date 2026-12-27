/**
 * Approving new figures, and pasting them in.
 *
 *   GET  /funds/drafts
 *        The figures waiting, each with its fund as the library has it now.
 *        Admins only.
 *   POST /funds/drafts/paste
 *        `{ text }`: the reply Claude or ChatGPT gave to the request the
 *        screen offers (`figuresRequest`). Each line passes the checks a fact
 *        sheet read by the monthly refresh passes, then waits for approval.
 *        Admins only. Answers how many were added, and why any line was not.
 *   POST /funds/drafts/approve
 *        `{ ids }`: saves those figures onto their funds. Super admins only:
 *        the owner decided that new figures go live only when they say so.
 *        Each is saved by itself, so one that is refused holds up no other.
 *   POST /funds/drafts/:id/dismiss
 *        Keeps the fund's current figures. Super admins only.
 */
import type { Context, Hono, MiddlewareHandler } from 'npm:hono';

import {
  APPROVE_LIMIT,
  approvedFund,
  type ApproveAnswer,
  type FundDraft,
  type PasteAnswer,
} from '../../../shared/funds/draft.ts';
import { checkReading, dayLabel, unattendedProblems } from '../../../shared/funds/factSheet.ts';
import { parseFundInput, type FactSheetCheck, type Fund } from '../../../shared/funds/fund.ts';
import {
  fundForRow,
  fundIndex,
  parsePastedFigures,
  readingForRow,
  type FundIndex,
} from '../../../shared/funds/pasted.ts';
import type { DraftStore } from './draft-store.ts';
import { DuplicateFundError, type FundStore } from './fund-store.ts';
import { pool } from './pool.ts';
import { readBody, signedInUserId, UUID } from './request.ts';

/** Each approval is its own transaction, so they can run side by side. */
const APPROVE_AT_ONCE = 8;

/** Funds read at a time; PostgREST answers at most 1,000 rows. */
const LIBRARY_PAGE = 900;

async function activeFunds(store: FundStore): Promise<Fund[]> {
  const funds: Fund[] = [];
  for (;;) {
    const page = await store.list({ limit: LIBRARY_PAGE, offset: funds.length });
    funds.push(...page.funds);
    if (!page.truncated) return funds;
  }
}

export interface DraftRouteDeps {
  store: () => FundStore;
  drafts: () => DraftStore;
  now?: () => Date;
  warn?: (message: string, detail?: Record<string, unknown>) => void;
}

const NOT_WAITING = 'These figures are no longer waiting.';

/**
 * Notes a decision on the fund. The decision stands by then, so a note that
 * cannot be written is logged, not answered as a decision that failed.
 */
async function note(deps: DraftRouteDeps, fundId: string, check: Omit<FactSheetCheck, 'at'>) {
  try {
    const at = (deps.now ?? (() => new Date()))().toISOString();
    await deps.store().recordCheck(fundId, { at, ...check });
  } catch (error) {
    deps.warn?.('Fund decision not noted', { fundId, error: String(error) });
  }
}

/** Saves one draft; the reason it could not be, or null once it is saved. */
async function approve(
  deps: DraftRouteDeps,
  draft: FundDraft,
  userId: string,
): Promise<string | null> {
  const next = approvedFund(draft.fund, draft.input, draft.linkWas);
  if ('reason' in next) return next.reason;
  // The figures were checked when they were read; checked again as they come
  // back from storage, so nothing reaches the library unchecked.
  const parsed = parseFundInput(next.input);
  if (!parsed.ok) return 'The figures no longer pass the library’s checks.';
  try {
    const outcome = await deps.drafts().approve(draft, parsed.value, userId);
    if (outcome === 'gone') return NOT_WAITING;
    if (outcome === 'changed') return 'The fund was changed at the same moment. Try again.';
  } catch (error) {
    if (error instanceof DuplicateFundError) return `${error.message}.`;
    // The others in the batch may be saved already: answer for this one alone.
    deps.warn?.('Fund approval failed', { fundId: draft.fund.id, error: String(error) });
    return 'The figures could not be saved. Open this page again before trying once more.';
  }
  await note(deps, draft.fund.id, {
    result: 'updated',
    note: `Approved the figures dated ${dayLabel(parsed.value.factSheetDate ?? '')}.`,
  });
  return null;
}

/** One pasted line put up for approval; the reason it was not, or null. */
async function addPasted(
  deps: DraftRouteDeps,
  funds: FundIndex,
  row: ReturnType<typeof parsePastedFigures>['rows'][number],
  /** Funds an earlier line was about. */
  seen: Set<string>,
  userId: string,
): Promise<string | null> {
  const fund = fundForRow(funds, row);
  if ('reason' in fund) return fund.reason;
  if (seen.has(fund.id)) return 'Listed twice; the first line was used.';
  seen.add(fund.id);
  // A manager may publish each month's sheet at a new address.
  const linked = { ...fund, factSheetUrl: row.sheetLink ?? fund.factSheetUrl };
  const checked = checkReading(
    linked,
    readingForRow(fund, row),
    (deps.now ?? (() => new Date()))(),
  );
  if (!checked.input) return checked.problems.join(' ');
  const added = await deps.drafts().propose({
    fundId: fund.id,
    input: checked.input,
    problems: [...checked.notes, ...unattendedProblems(fund, checked.input)],
    source: 'paste',
    linkWas: fund.factSheetUrl,
    userId,
  });
  return added ? null : 'Figures from a later fact sheet are already waiting for approval.';
}

export function registerDraftRoutes(
  app: Hono,
  guards: { admin: MiddlewareHandler; owner: MiddlewareHandler },
  deps: DraftRouteDeps,
): void {
  app.get('/funds/drafts', guards.admin, async (c) =>
    c.json({ drafts: await deps.drafts().open() }),
  );

  app.post('/funds/drafts/paste', guards.admin, async (c: Context) => {
    const body = (await readBody(c)) as { text?: unknown } | null;
    if (typeof body?.text !== 'string' || !body.text.trim()) {
      return c.json({ error: 'Paste the reply first', code: 'VALIDATION_FAILED' }, 400);
    }
    const { rows, refused } = parsePastedFigures(body.text);
    const funds = fundIndex(rows.length > 0 ? await activeFunds(deps.store()) : []);
    const answer: PasteAnswer = { added: 0, refused: [...refused] };
    const seen = new Set<string>();
    for (const row of rows) {
      const reason = await addPasted(deps, funds, row, seen, signedInUserId(c));
      if (reason) answer.refused.push({ line: row.line, fund: row.fund ?? row.isin ?? '', reason });
      else answer.added += 1;
    }
    answer.refused.sort((a, b) => a.line - b.line);
    return c.json(answer);
  });

  app.post('/funds/drafts/approve', guards.owner, async (c: Context) => {
    const body = (await readBody(c)) as { ids?: unknown } | null;
    const ids = Array.isArray(body?.ids) ? [...new Set(body.ids)] : [];
    if (
      ids.length === 0 ||
      ids.length > APPROVE_LIMIT ||
      !ids.every((id): id is string => typeof id === 'string' && UUID.test(id))
    ) {
      return c.json(
        { error: `Give up to ${APPROVE_LIMIT} drafts`, code: 'VALIDATION_FAILED' },
        400,
      );
    }
    const drafts = await deps.drafts().open(ids);
    const answer: ApproveAnswer = { approved: [], refused: [] };
    const userId = signedInUserId(c);
    const reasons = await pool(drafts, APPROVE_AT_ONCE, (draft) => approve(deps, draft, userId));
    for (const [i, draft] of drafts.entries()) {
      const reason = reasons[i];
      if (reason) answer.refused.push({ id: draft.id, fund: draft.fund.name, reason });
      else answer.approved.push(draft.id);
    }
    for (const id of ids) {
      if (!drafts.some((draft) => draft.id === id)) {
        answer.refused.push({ id, fund: '', reason: NOT_WAITING });
      }
    }
    return c.json(answer);
  });

  app.post('/funds/drafts/:id/dismiss', guards.owner, async (c) => {
    const id = c.req.param('id');
    const [draft] = UUID.test(id) ? await deps.drafts().open([id]) : [];
    if (!draft || !(await deps.drafts().dismiss(id, signedInUserId(c)))) {
      return c.json({ error: 'These figures are no longer waiting', code: 'NOT_FOUND' }, 404);
    }
    await note(deps, draft.fund.id, {
      result: 'current',
      note: `Kept the current figures over those dated ${dayLabel(draft.input.factSheetDate ?? '')}.`,
    });
    return c.json({ dismissed: id });
  });
}
