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

/** One will held for an adviser, as the adviser's list shows it. Admins only. */
export interface HeldWill {
  id: string;
  /** Whose will it is. */
  userId: string;
  /** The name the will is in. */
  name: string;
  complexity: WillComplexity;
  /** Why the rules held it: the answers' `review` issues. */
  reasons: WillIssue[];
  createdAt: string;
  draftedAt: string | null;
}

export interface SavedWorking {
  /** What was kept, exactly as it was sent. Read it with `readWorking`. */
  answers: unknown;
  updatedAt: string | null;
}

/** Whether clients may use the builder, and when and by whom it was last changed. */
export interface WillBuilderSetting {
  enabled: boolean;
  updatedAt: string | null;
  /** The user id of the admin who last changed it. */
  updatedBy: string | null;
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

/**
 * The last session token a call was given, and when it expires, for a save
 * that cannot wait for one: see `send`'s `keepalive`.
 */
let lastSession: { token: string; expiresAt: number } | null = null;

/** A token is used from memory only with this long still to run. */
const TOKEN_MARGIN_MS = 60_000;

/** When a session token (a JWT) expires, in ms, or null if it does not say. */
function expiresAt(token: string): number | null {
  try {
    const payload = token.split('.')[1] ?? '';
    const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
    const exp = (JSON.parse(json) as { exp?: unknown }).exp;
    return typeof exp === 'number' ? exp * 1000 : null;
  } catch {
    return null;
  }
}

function remember(token: string | null): void {
  const expires = token ? expiresAt(token) : null;
  lastSession = token && expires ? { token, expiresAt: expires } : null;
}

/** The remembered token, if it has a while still to run. */
function tokenInHand(): string | null {
  return lastSession && lastSession.expiresAt - Date.now() > TOKEN_MARGIN_MS
    ? lastSession.token
    : null;
}

/**
 * Browsers refuse a keepalive request whose body passes 64 KiB (shared by
 * every keepalive request still out), so a larger body goes as an ordinary
 * request, which at least still works while the page stays open.
 */
const KEEPALIVE_MAX_BYTES = 60_000;

export interface SendOptions {
  /**
   * The request is for a page that may be going away (a reload, a closed tab,
   * another site). It is started within the caller's turn, with the session
   * token from memory when there is one, because an unloading page runs no
   * later task; and it is marked `keepalive` so the browser finishes it after
   * the page has gone.
   *
   * It carries `Authorization`, so it needs a CORS preflight, and Chromium
   * drops a keepalive request whose preflight it has to send while the page
   * unloads. It is delivered because the preflight is already cached: the
   * function's shell allows POST and these headers with `maxAge`
   * (`server/function-shell.ts`), and opening the questionnaire preflights
   * the same URL. Browsers keep that for a while (Chromium: two hours), so
   * keep `maxAge` there.
   */
  keepalive?: boolean;
}

async function send(
  method: 'GET' | 'POST',
  path: string,
  body: unknown,
  needsSession: boolean,
  { keepalive = false }: SendOptions = {},
): Promise<Response> {
  // `??` awaits only when there is no token in hand, so with one the fetch
  // below starts before this function first yields.
  const token = needsSession
    ? ((keepalive ? tokenInHand() : null) ?? (await api.getAccessToken()))
    : null;
  if (needsSession && !token) throw new WillsApiError('Sign in required', 401, 'AUTH_REQUIRED');
  if (needsSession) remember(token);
  const text = body === undefined ? undefined : JSON.stringify(body);
  try {
    return await fetch(`${WILLS_BASE_URL}${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(text === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: text,
      ...(keepalive
        ? { keepalive: new TextEncoder().encode(text ?? '').length <= KEEPALIVE_MAX_BYTES }
        : {}),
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
  options?: SendOptions,
): Promise<T> {
  const response = await send(method, path, body, needsSession, options);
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
  /** The setting in full. Admins only. */
  setting: () => call<WillBuilderSetting>('GET', '/setting'),
  /** Switches the builder on or off for clients. Admins only; audited. */
  saveSetting: (enabled: boolean) => call<WillBuilderSetting>('POST', '/setting', { enabled }),

  /** The questionnaire as the person left it, or `answers: null`. */
  savedAnswers: () => call<SavedWorking>('GET', '/answers'),
  /**
   * Keeps the questionnaire between sittings. `null` forgets it. With
   * `keepalive`, the save is one the page may not live to see finished.
   */
  saveAnswers: (working: WillWorking | null, options?: SendOptions) =>
    call<{ updatedAt: string | null }>('POST', '/answers', { answers: working }, true, options),

  /** What the rules make of a finished set of answers. */
  assess: (answers: WillAnswers) =>
    call<{ assessment: WillAssessmentSummary }>('POST', '/assess', { answers }),

  /** The person's wills, newest first. */
  list: () => call<{ wills: WillSummary[] }>('GET', '/drafts'),
  /** Starts a draft. It answers at once; `get` says how the draft ended. */
  draft: (answers: WillAnswers) => call<WillView>('POST', '/drafts', { answers }),
  get: (id: string) => call<WillView>('GET', will(id)),
  /** Every client's wills held for an adviser, the longest waiting first. Admins only. */
  held: () => call<{ wills: HeldWill[] }>('GET', '/review'),
  /**
   * Makes a drafted will the document to sign. For a will held for an
   * adviser, only an admin may: it is how the will is released to the client.
   */
  issue: (id: string) => call<WillView>('POST', `${will(id)}/issue`, {}),

  /** The drafted will laid out to print, marked as a draft. */
  previewPdf: (id: string) => pdf(`${will(id)}/preview.pdf`),
  /** The issued will, exactly as it was stored. */
  documentPdf: (id: string) => pdf(`${will(id)}/document.pdf`),
};
