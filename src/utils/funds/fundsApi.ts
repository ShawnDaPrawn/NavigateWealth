/**
 * The browser's half of the `funds` Edge Function
 * (src/supabase/functions/funds/library-routes.ts).
 *
 * The function is not the main one, so `api` (which is bound to
 * `make-server-91ed8379`) cannot call it; this borrows `api`'s session token
 * and calls the function directly. Reading needs a signed-in session;
 * adding or changing a fund needs an admin.
 */
import { api } from '../api/client';
import { supabaseUrl } from '../supabase/info';
import type { Fund, FundInput, FundInputErrors } from '../../shared/funds/fund';
import {
  APPROVE_LIMIT,
  type ApproveAnswer,
  type FundDraft,
  type PasteAnswer,
} from '../../shared/funds/draft';
import type { FactSheetAnswer } from '../../shared/funds/factSheet';
import type { PlatformAnswer, PlatformImport, PlatformLink } from '../../shared/funds/platforms';
import type { PublicFundList, WebsiteAnswer } from '../../shared/funds/website';

export const FUNDS_BASE_URL = `${supabaseUrl}/functions/v1/funds`;

export class FundsApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    /** For VALIDATION_FAILED: what is wrong, by field. */
    readonly fields?: FundInputErrors,
  ) {
    super(message);
    this.name = 'FundsApiError';
  }
}

async function call<T>(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown): Promise<T> {
  const token = await api.getAccessToken();
  if (!token) throw new FundsApiError('Sign in required', 401, 'AUTH_REQUIRED');
  const response = await fetch(`${FUNDS_BASE_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await response.json().catch(() => null)) as
    (T & { error?: string; code?: string; fields?: FundInputErrors }) | null;
  if (!response.ok) {
    throw new FundsApiError(
      json?.error ?? `Request failed (${response.status})`,
      response.status,
      json?.code ?? 'REQUEST_FAILED',
      json?.fields,
    );
  }
  return json as T;
}

/** Within the funds function's PLATFORM_ADD_MAX and PLATFORM_LINKS_MAX. */
const PLATFORM_BATCH = 100;

/** Within the funds function's LIBRARY_LIST_LIMIT, which one change may name. */
const WEBSITE_BATCH = 300;

/** The funds function's LIBRARY_IDS_LIMIT: ids it takes in one request. */
const BY_IDS_BATCH = 100;

export interface FundList {
  funds: Fund[];
  /** More funds matched than were returned. */
  truncated: boolean;
}

/** The public page's list. No session, so no token is sent. */
export async function fetchPublicFunds(signal?: AbortSignal): Promise<PublicFundList> {
  const response = await fetch(`${FUNDS_BASE_URL}/website`, { signal });
  const json = (await response.json().catch(() => null)) as Partial<PublicFundList> | null;
  if (!response.ok || !Array.isArray(json?.funds)) {
    throw new FundsApiError('The fund list did not load', response.status, 'REQUEST_FAILED');
  }
  return { funds: json.funds };
}

export const fundsApi = {
  list: (options: { q?: string; includeArchived?: boolean; offset?: number } = {}) => {
    const params = new URLSearchParams();
    if (options.q) params.set('q', options.q);
    if (options.includeArchived) params.set('archived', '1');
    if (options.offset) params.set('offset', String(options.offset));
    const query = params.toString();
    return call<FundList>('GET', `/library${query ? `?${query}` : ''}`);
  },
  /**
   * These funds by id, archived included, wherever they fall in the list. The
   * function takes at most BY_IDS_BATCH ids a request, so more go in batches.
   */
  byIds: async (ids: string[]): Promise<FundList> => {
    const batches: string[][] = [];
    for (let i = 0; i < ids.length; i += BY_IDS_BATCH) batches.push(ids.slice(i, i + BY_IDS_BATCH));
    const lists = await Promise.all(
      batches.map((batch) =>
        call<FundList>('GET', `/library?ids=${batch.map(encodeURIComponent).join(',')}`),
      ),
    );
    return { funds: lists.flatMap((list) => list.funds), truncated: false };
  },
  /** Admin only: how many active policies hold each fund, by fund id. */
  usage: () => call<{ counts: Record<string, number> }>('GET', '/library/usage'),
  /** Admin only. */
  create: (input: FundInput) => call<{ fund: Fund }>('POST', '/library', input),
  /** Admin only. `archived` takes the fund out of the list, or brings it back. */
  update: (id: string, input: FundInput, archived = false) =>
    call<{ fund: Fund }>('PUT', `/library/${encodeURIComponent(id)}`, { ...input, archived }),
  /**
   * Admin only. Reads the fund's saved fact sheet link and checks the figures;
   * saves nothing. `input` is the fund as it would be saved, or null with
   * `problems` saying why not.
   */
  readFactSheet: (id: string) =>
    call<FactSheetAnswer>('POST', `/library/${encodeURIComponent(id)}/read-fact-sheet`),
  /** Admin only: new figures waiting for approval. */
  drafts: () => call<{ drafts: FundDraft[] }>('GET', '/drafts'),
  /** Admin only: puts the figures in Claude's or ChatGPT's reply up for approval. */
  pasteFigures: (text: string) => call<PasteAnswer>('POST', '/drafts/paste', { text }),
  /**
   * Super admin only: saves these figures onto their funds. The function takes
   * at most APPROVE_LIMIT a request, so more go in batches, one after another.
   */
  approveDrafts: async (ids: string[]): Promise<ApproveAnswer> => {
    const answer: ApproveAnswer = { approved: [], refused: [] };
    for (let i = 0; i < ids.length; i += APPROVE_LIMIT) {
      const batch = await call<ApproveAnswer>('POST', '/drafts/approve', {
        ids: ids.slice(i, i + APPROVE_LIMIT),
      });
      answer.approved.push(...batch.approved);
      answer.refused.push(...batch.refused);
    }
    return answer;
  },
  /** Super admin only: keeps the fund's current figures. */
  dismissDraft: (id: string) =>
    call<{ dismissed: string }>('POST', `/drafts/${encodeURIComponent(id)}/dismiss`),
  /** Admin only: which platforms offer each fund. */
  platforms: () => call<{ links: PlatformLink[] }>('GET', '/platforms'),
  /**
   * Super admin only: saves a platform's list as settled on the screen. A
   * platform can list thousands of funds, so it goes in batches, one after
   * another. Classes no longer listed go last: whether a fund is still on a
   * platform is settled once the rest are saved.
   */
  importPlatform: async (list: PlatformImport): Promise<PlatformAnswer> => {
    const answer: PlatformAnswer = {
      added: 0,
      linked: 0,
      removed: 0,
      offWebsite: [],
      refused: [],
    };
    for (const key of ['links', 'add', 'remove'] as const) {
      for (let i = 0; i < list[key].length; i += PLATFORM_BATCH) {
        const batch = await call<PlatformAnswer>('POST', '/platforms', {
          platform: list.platform,
          [key]: list[key].slice(i, i + PLATFORM_BATCH),
        });
        answer.added += batch.added;
        answer.linked += batch.linked;
        answer.removed += batch.removed;
        answer.offWebsite.push(...batch.offWebsite);
        answer.refused.push(...batch.refused);
      }
    }
    return answer;
  },
  /**
   * Super admin only: puts funds on the public page or takes them off, in
   * batches, one after another.
   */
  setWebsite: async (change: { add: string[]; remove: string[] }): Promise<WebsiteAnswer> => {
    const answer: WebsiteAnswer = { added: 0, removed: 0, refused: [] };
    for (const key of ['add', 'remove'] as const) {
      for (let i = 0; i < change[key].length; i += WEBSITE_BATCH) {
        const ids = change[key].slice(i, i + WEBSITE_BATCH);
        const batch = await call<WebsiteAnswer>('POST', '/website', { [key]: ids });
        answer.added += batch.added;
        answer.removed += batch.removed;
        answer.refused.push(...batch.refused);
      }
    }
    return answer;
  },
};
