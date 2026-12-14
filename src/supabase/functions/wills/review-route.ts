/**
 * GET /wills/review    the wills held for an adviser
 *
 * A will the rules class as needing an adviser is drafted, then held: its
 * owner is told an adviser is reading it and cannot read it yet. This is the
 * adviser's list of those wills, across every client, the one waiting
 * longest first. Each line says whose will it is and why the rules held it,
 * and nothing of its text or the answers: the admin opens the will by its id
 * (`GET /wills/drafts/:id`, the draft's PDF) and releases it by issuing it
 * (`POST /wills/drafts/:id/issue`), as `issue-route.ts` allows an admin only.
 *
 * For admins whatever the setting says: a client never sees the list.
 */
import type { Hono } from 'npm:hono';

import { adminOnly } from './client-gate.ts';
import type { StoredWill, WillStore } from './store.ts';

/** The most wills the list holds. An adviser works through far fewer at once. */
export const REVIEW_LISTED = 100;

export interface ReviewRouteOptions {
  store: WillStore;
}

/** One line of the adviser's list. */
export const heldWillSummary = (will: StoredWill) => ({
  id: will.id,
  userId: will.userId,
  name: will.answers.testator.fullName,
  complexity: will.assessment.complexity,
  reasons: will.assessment.issues.filter((issue) => issue.severity === 'review'),
  createdAt: will.createdAt,
  draftedAt: will.draftedAt,
});

export function registerReviewRoute(app: Hono, { store }: ReviewRouteOptions): void {
  app.get('/wills/review', adminOnly, async (c) => {
    c.header('Cache-Control', 'no-store');
    const wills = await store.listHeld(REVIEW_LISTED);
    return c.json({ wills: wills.map(heldWillSummary) });
  });
}
