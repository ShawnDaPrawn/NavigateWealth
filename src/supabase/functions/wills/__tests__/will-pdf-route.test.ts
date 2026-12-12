// @vitest-environment node
/**
 * GET /wills/drafts/:id/preview.pdf: who is given the drafted will as a PDF.
 *
 * Run: npx vitest run src/supabase/functions/wills/__tests__/will-pdf-route.test.ts
 */
import { Hono, type MiddlewareHandler } from 'hono';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';

import { assessWill, planWill, writeWill, type WrittenWill } from '../../../../shared/wills/index';
import { simpleWill, TODAY } from '../../../../shared/wills/__tests__/fixtures';
import type { DraftResult } from '../store';
import { registerWillPdfRoutes } from '../will-pdf-route';
import { memoryStore } from './memory-store';

const CLIENT = '11111111-1111-4111-8111-111111111111';
const OTHER_CLIENT = '22222222-2222-4222-8222-222222222222';
const ADMIN = '99999999-9999-4999-8999-999999999999';
const NOW = Date.parse('2026-12-12T08:00:00Z');

const signedInAs =
  (userId: string, role = 'client'): MiddlewareHandler =>
  async (c, next) => {
    c.set('userId', userId);
    c.set('userRole', role);
    await next();
  };

function writtenWill(): WrittenWill {
  const answers = simpleWill();
  const plan = planWill(answers, assessWill(answers, TODAY));
  const drafted = new Map<string, string[]>();
  for (const clause of plan.clauses) {
    if (clause.kind !== 'drafted') continue;
    for (const item of clause.items) {
      drafted.set(item.id, [`I leave my estate to ${item.requiredTokens.join(' and ')}.`]);
    }
  }
  return writeWill(answers, plan, drafted);
}

/** A stored will that ended the way the test says, and an app each person can ask. */
async function setUp(result?: DraftResult, fullName?: string) {
  const store = memoryStore(() => NOW);
  const answers = simpleWill();
  if (fullName) answers.testator.fullName = fullName;
  const assessment = assessWill(answers, TODAY);
  const { id } = await store.create({
    userId: CLIENT,
    createdBy: CLIENT,
    answers,
    assessment: {
      complexity: assessment.complexity,
      canIssue: assessment.canIssue,
      heldForReview: assessment.heldForReview,
      issues: assessment.issues,
    },
    engineVersion: 'test',
    model: 'test',
  });
  if (result) await store.finish(id, result);

  const preview = (guard?: MiddlewareHandler, willId = id) => {
    const app = new Hono();
    if (guard) app.use('*', guard);
    registerWillPdfRoutes(app, { store, now: () => NOW });
    return app.request(`/wills/drafts/${willId}/preview.pdf`);
  };
  return { id, preview };
}

describe('GET /wills/drafts/:id/preview.pdf', () => {
  it('gives the owner their drafted will as a PDF marked as a draft', async () => {
    const { preview } = await setUp({ status: 'ready', will: writtenWill() });

    const response = await preview(signedInAs(CLIENT));

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('application/pdf');
    expect(response.headers.get('Content-Disposition')).toBe('inline; filename="will-draft.pdf"');
    // A will is not left in a cache between the server and its owner.
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    const doc = await PDFDocument.load(new Uint8Array(await response.arrayBuffer()));
    expect(doc.getTitle()).toBe('Last Will and Testament (draft)');
    expect(doc.getPageCount()).toBeGreaterThan(0);
    expect(doc.getCreationDate()?.getTime()).toBe(NOW);
  });

  it('gives it to an admin, and to nobody else', async () => {
    const { preview } = await setUp({ status: 'ready', will: writtenWill() });

    expect((await preview(signedInAs(ADMIN, 'admin'))).status).toBe(200);

    const stranger = await preview(signedInAs(OTHER_CLIENT));
    expect(stranger.status).toBe(404);
    expect(await stranger.json()).toMatchObject({ code: 'WILL_NOT_FOUND' });

    const nobody = await preview();
    expect(nobody.status).toBe(401);
    expect(await nobody.json()).toMatchObject({ code: 'AUTH_REQUIRED' });
  });

  it('keeps a will that is held for an adviser from its owner', async () => {
    const { preview } = await setUp({ status: 'held_for_review', will: writtenWill() });

    const owner = await preview(signedInAs(CLIENT));
    expect(owner.status).toBe(409);
    expect(await owner.json()).toMatchObject({ code: 'WILL_HELD_FOR_REVIEW' });

    expect((await preview(signedInAs(ADMIN, 'super_admin'))).status).toBe(200);
  });

  it.each<[string, DraftResult | undefined]>([
    ['is still being drafted', undefined],
    ['needs an adviser', { status: 'needs_adviser', findings: [] }],
    ['failed', { status: 'failed', failure: 'AI_BUSY' }],
  ])('says there is no will to show when the draft %s', async (_what, result) => {
    const { preview } = await setUp(result);

    const response = await preview(signedInAs(CLIENT));

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: 'WILL_NOT_DRAFTED',
      status: result?.status ?? 'drafting',
    });
  });

  it.each([
    ['an id that is not one', 'not-a-uuid'],
    ['a will that does not exist', '00000000-0000-4000-8000-999999999999'],
  ])('answers 404 for %s', async (_what, id) => {
    const { preview } = await setUp({ status: 'ready', will: writtenWill() });

    expect((await preview(signedInAs(CLIENT), id)).status).toBe(404);
  });

  it('says which letters it cannot print instead of printing a different name', async () => {
    const { preview } = await setUp({ status: 'ready', will: writtenWill() }, 'Ṋdivhuwo Mudau');

    const response = await preview(signedInAs(CLIENT));

    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ code: 'WILL_NOT_PRINTABLE', characters: ['Ṋ'] });
  });
});
