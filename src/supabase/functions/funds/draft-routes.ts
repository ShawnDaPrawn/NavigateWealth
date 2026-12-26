/**
 * Approving new figures.
 *
 *   GET  /funds/drafts
 *        The figures waiting, each with its fund as the library has it now.
 *        Admins only.
 *   POST /funds/drafts/approve
 *        `{ ids }`: saves those figures onto their funds. Super admins only:
 *        the owner decided that new figures go live only when they say so.
 *        Each is saved by itself, so one that is refused holds up no other.
 *   POST /funds/drafts/:id/dismiss
 *        Keeps the fund's current figures. Super admins only.
 */
import type { Context, Hono, MiddlewareHandler } from 'npm:hono';

import { approvedFund, type ApproveAnswer, type FundDraft } from '../../../shared/funds/draft.ts';
import { dayLabel } from '../../../shared/funds/factSheet.ts';
import { parseFundInput } from '../../../shared/funds/fund.ts';
import type { DraftStore } from './draft-store.ts';
import { DuplicateFundError, type FundStore } from './fund-store.ts';
import { readBody, signedInUserId, UUID } from './request.ts';

export const APPROVE_LIMIT = 200;

export interface DraftRouteDeps {
  store: () => FundStore;
  drafts: () => DraftStore;
  now?: () => Date;
}

/** Saves one draft; the reason it could not be, or null once it is saved. */
async function approve(
  deps: DraftRouteDeps,
  draft: FundDraft,
  userId: string,
): Promise<string | null> {
  const next = approvedFund(draft.fund, draft.input);
  if ('reason' in next) return next.reason;
  // The figures were checked when they were read; checked again as they come
  // back from storage, so nothing reaches the library unchecked.
  const parsed = parseFundInput(next.input);
  if (!parsed.ok) return 'The figures no longer pass the library’s checks.';
  try {
    const { store } = deps;
    const saved = await store().saveReading(
      draft.fund.id,
      parsed.value,
      draft.fund.updatedAt,
      userId,
    );
    if (!saved) return 'The fund was changed at the same moment. Try again.';
  } catch (error) {
    if (error instanceof DuplicateFundError) return `${error.message}.`;
    throw error;
  }
  await deps.drafts().decide(draft.id, 'approved', userId);
  await deps.store().recordCheck(draft.fund.id, {
    at: (deps.now ?? (() => new Date()))().toISOString(),
    result: 'updated',
    note: `Approved the figures dated ${dayLabel(parsed.value.factSheetDate ?? '')}.`,
  });
  return null;
}

export function registerDraftRoutes(
  app: Hono,
  guards: { admin: MiddlewareHandler; owner: MiddlewareHandler },
  deps: DraftRouteDeps,
): void {
  app.get('/funds/drafts', guards.admin, async (c) =>
    c.json({ drafts: await deps.drafts().open() }),
  );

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
    for (const draft of drafts) {
      const reason = await approve(deps, draft, signedInUserId(c));
      if (reason) answer.refused.push({ id: draft.id, fund: draft.fund.name, reason });
      else answer.approved.push(draft.id);
    }
    for (const id of ids) {
      if (!drafts.some((draft) => draft.id === id)) {
        answer.refused.push({ id, fund: '', reason: 'These figures are no longer waiting.' });
      }
    }
    return c.json(answer);
  });

  app.post('/funds/drafts/:id/dismiss', guards.owner, async (c) => {
    const id = c.req.param('id');
    const [draft] = UUID.test(id) ? await deps.drafts().open([id]) : [];
    if (!draft || !(await deps.drafts().decide(id, 'dismissed', signedInUserId(c)))) {
      return c.json({ error: 'These figures are no longer waiting', code: 'NOT_FOUND' }, 404);
    }
    await deps.store().recordCheck(draft.fund.id, {
      at: (deps.now ?? (() => new Date()))().toISOString(),
      result: 'current',
      note: `Kept the current figures over those dated ${dayLabel(draft.input.factSheetDate ?? '')}.`,
    });
    return c.json({ dismissed: id });
  });
}
