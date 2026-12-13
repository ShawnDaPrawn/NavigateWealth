/**
 * The browser's half of the will builder's routes
 * (src/supabase/functions/wills/).
 *
 * The will builder has an Edge Function of its own, so `api`, which is bound
 * to the main one, cannot reach it; this borrows `api`'s session token and
 * calls the function directly. Every route here needs a signed-in session but
 * `status`, which says only whether the builder is offered to clients.
 *
 * A failure is a `WillsApiError` carrying the server's code, so a screen can
 * tell "switched off" from "a draft is already running" without reading the
 * message.
 */
import { api } from '../api/client';
import type { WillAnswers } from '../../shared/wills/answers';
import type { WillComplexity } from '../../shared/wills/assess';
import type { WrittenWill } from '../../shared/wills/draft/writeWill';
import type { WillIssue } from '../../shared/wills/issues';
import type { WillWorking } from '../../shared/wills/questionnaire/working';
import { WILLS_BASE_URL } from './verifyWill';

export type WillStatus =
  'drafting' | 'ready' | 'held_for_review' | 'needs_adviser' | 'failed' | 'issued';

export interface WillAssessmentSummary {
  complexity: WillComplexity;
  canIssue: boolean;
  heldForReview: boolean;
  issues: WillIssue[];
}

/** The record of an issued will: the code on every page, and the file's fingerprint. */
export interface WillIssueRecord {
  code: string;
  issuedAt: string;
  sha256: string;
  pages: number;
  bytes: number;
}

/** One will, as its owner is shown it. */
export interface WillView {
  id: string;
  status: WillStatus;
  assessment: WillAssessmentSummary;
  /** The drafted text. Absent while drafting, and while an adviser holds it. */
  will?: WrittenWill;
  /** Why drafting ended without a will, as a code such as `AI_TOO_SLOW`. */
  failure?: string;
  issue?: WillIssueRecord;
  createdAt: string;
  draftedAt: string | null;
}

/** One line of a person's list of wills. */
export interface WillSummary {
  id: string;
  status: WillStatus;
  complexity: WillComplexity;
  failure?: string;
  issue?: Pick<WillIssueRecord, 'code' | 'issuedAt' | 'pages'>;
  createdAt: string;
  draftedAt: string | null;
}

export interface SavedWorking {
  /** What was kept, exactly as it was sent. Read it with `readWorking`. */
  answers: unknown;
  updatedAt: string | null;
}

export class WillsApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    /** Whatever else the server said: an assessment, a will id, a wait. */
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'WillsApiError';
  }
}

const NETWORK = 'The will builder could not be reached. Check your connection and try again.';

async function send(
  method: 'GET' | 'POST',
  path: string,
  body: unknown,
  needsSession: boolean,
): Promise<Response> {
  const token = needsSession ? await api.getAccessToken() : null;
  if (needsSession && !token) throw new WillsApiError('Sign in required', 401, 'AUTH_REQUIRED');
  try {
    return await fetch(`${WILLS_BASE_URL}${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new WillsApiError(NETWORK, 0, 'NETWORK');
  }
}

async function refusal(response: Response): Promise<WillsApiError> {
  const json = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  const { error, code, ...details } = json ?? {};
  return new WillsApiError(
    typeof error === 'string' ? error : `Request failed (${response.status})`,
    response.status,
    typeof code === 'string' ? code : 'REQUEST_FAILED',
    details,
  );
}

async function call<T>(
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
  needsSession = true,
): Promise<T> {
  const response = await send(method, path, body, needsSession);
  if (!response.ok) throw await refusal(response);
  return (await response.json()) as T;
}

/** A will's pages. The file needs the session, so it is fetched, not linked to. */
async function pdf(path: string): Promise<Blob> {
  const response = await send('GET', path, undefined, true);
  if (!response.ok) throw await refusal(response);
  return response.blob();
}

const will = (id: string) => `/drafts/${encodeURIComponent(id)}`;

export const willsApi = {
  /** Whether the builder is offered to clients. Needs no session. */
  status: () => call<{ enabled: boolean }>('GET', '/status', undefined, false),

  /** The questionnaire as the person left it, or `answers: null`. */
  savedAnswers: () => call<SavedWorking>('GET', '/answers'),
  /** Keeps the questionnaire between sittings. `null` forgets it. */
  saveAnswers: (working: WillWorking | null) =>
    call<{ updatedAt: string | null }>('POST', '/answers', { answers: working }),

  /** What the rules make of a finished set of answers. */
  assess: (answers: WillAnswers) =>
    call<{ assessment: WillAssessmentSummary }>('POST', '/assess', { answers }),

  /** The person's wills, newest first. */
  list: () => call<{ wills: WillSummary[] }>('GET', '/drafts'),
  /** Starts a draft. It answers at once; `get` says how the draft ended. */
  draft: (answers: WillAnswers) => call<WillView>('POST', '/drafts', { answers }),
  get: (id: string) => call<WillView>('GET', will(id)),
  /** Makes a drafted will the document to sign. */
  issue: (id: string) => call<WillView>('POST', `${will(id)}/issue`, {}),

  /** The drafted will laid out to print, marked as a draft. */
  previewPdf: (id: string) => pdf(`${will(id)}/preview.pdf`),
  /** The issued will, exactly as it was stored. */
  documentPdf: (id: string) => pdf(`${will(id)}/document.pdf`),
};
