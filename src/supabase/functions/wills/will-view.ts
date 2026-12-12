/**
 * What a caller is shown of a stored will.
 *
 * The answers stay on the server. A will that is held for an adviser is shown
 * to an admin only: the client receives it once it has been read. Where the
 * issued file is kept stays on the server too; the caller asks for the file by
 * the will's id.
 */
import type { Caller } from './caller.ts';
import { mayRead, type StoredWill } from './store.ts';

export const willView = (will: StoredWill, who: Caller) => ({
  id: will.id,
  status: will.status,
  assessment: will.assessment,
  ...(will.will && mayRead(will, who) ? { will: will.will } : {}),
  ...(will.findings ? { findings: will.findings } : {}),
  ...(will.failure ? { failure: will.failure } : {}),
  ...(will.issue
    ? {
        issue: {
          code: will.issue.code,
          issuedAt: will.issue.issuedAt,
          sha256: will.issue.sha256,
          pages: will.issue.pages,
          bytes: will.issue.bytes,
        },
      }
    : {}),
  createdAt: will.createdAt,
  draftedAt: will.draftedAt,
});

/**
 * One line of a person's list of wills: enough to say what each is and to
 * open it, and nothing of its text.
 */
export const willSummary = (will: StoredWill) => ({
  id: will.id,
  status: will.status,
  complexity: will.assessment.complexity,
  ...(will.failure ? { failure: will.failure } : {}),
  ...(will.issue
    ? { issue: { code: will.issue.code, issuedAt: will.issue.issuedAt, pages: will.issue.pages } }
    : {}),
  createdAt: will.createdAt,
  draftedAt: will.draftedAt,
});
