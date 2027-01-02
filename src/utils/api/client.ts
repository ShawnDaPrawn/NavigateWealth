/**
 * Centralized API Client
 *
 * Single source of truth for all API calls
 * - Consistent error handling
 * - Automatic token management
 * - TypeScript type safety
 * - Request/response interceptors
 */

import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { supabaseUrl } from '../supabase/info';
import { createClient } from '../supabase/client';
import { setRetriedByCaller } from '../quality/fetchRetryOwnership';
import { isNetworkFailure } from '../network/connectivity';
import { refusesAccount } from '../auth/accountRefused';
import { describeWrite, RepeatedWrites } from './repeatedWrite';

/**
 * Custom event dispatched when the API client detects the auth session is
 * irrecoverably dead (getSession + refreshSession both failed).
 * AuthContext listens for this to clear stale user state and redirect to login.
 */
export const AUTH_SESSION_EXPIRED_EVENT = 'navigate-wealth:session-expired';

/** Debounce guard — only dispatch once per 2s window to prevent event storms
 *  when multiple queries detect the dead session simultaneously. */
let lastSessionExpiredDispatch = 0;

export function dispatchSessionExpired() {
  if (typeof window !== 'undefined') {
    const now = Date.now();
    if (now - lastSessionExpiredDispatch < 2000) return; // skip if fired recently
    lastSessionExpiredDispatch = now;
    window.dispatchEvent(new CustomEvent(AUTH_SESSION_EXPIRED_EVENT));
  }
}

/**
 * Dispatched when the server refuses the signed-in account itself: it is
 * suspended or closed, or this sign-in has to enter an emailed code (again).
 * `detail` is the server's code; see utils/auth/accountRefused.ts.
 */
export const ACCOUNT_REFUSED_EVENT = 'navigate-wealth:account-refused';

/**
 * API Error Class
 * Defined here to ensure it's always available before use
 */
export class APIError extends Error {
  constructor(
    message: string,
    public statusCode: number,
    public code?: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = 'APIError';
    // Restore prototype chain for proper instanceof checks
    Object.setPrototypeOf(this, APIError.prototype);
  }
}

export interface APIRequestOptions extends RequestInit {
  /**
   * Try again, up to three times, when the server was busy or gave no answer.
   *
   * On by default for a read only. A request that got no answer may have been
   * done all the same, so a repeated save, upload or send does it twice: two
   * emails, two invitations, two copies of a document. Switch it on for a write
   * only when the server recognises the repeat, or when doing it twice does no
   * harm.
   */
  retryTransientFailures?: boolean;
  /**
   * Send this bearer token instead of reading the session.
   *
   * A request carrying it performs NO auth calls — no `getSession()`, and no
   * refresh-and-retry on a 401. That is the whole point of the option, not an
   * incidental detail: `supabase.auth.getSession()` queues behind the auth
   * lock, and auth-js holds that lock for the entire duration of every
   * `onAuthStateChange` subscriber callback — which, in this app, includes
   * `AuthContext`'s profile hydration. So a caller that already has a token
   * from the auth event (see `AdminDataPrefetch`) and asks for the session
   * anyway would be serialised behind that hydration, and if it awaited the
   * result from inside the callback it would deadlock against it.
   *
   * Because there is no refresh, an expired token here simply 401s. Only pass
   * one that has just come from the auth pipeline, and only for work that is
   * safe to lose.
   */
  accessToken?: string;
}

const NETWORK_ERROR_MESSAGE = 'Network error. Please check your connection.';

/**
 * `unanswered`: the connection dropped, or the sign-in service was down, so
 * nothing is known about the session. It must not be treated as expired: that
 * signed people out, and lost their unsaved work, over a dropped connection.
 */
type RefreshResult = { token: string | null; unanswered?: boolean };

class APIClient {
  private baseURL = `${supabaseUrl}/functions/v1/make-server-91ed8379`;

  // Mutex for session refresh: prevents concurrent refreshSession() calls from
  // racing each other when multiple queries fire simultaneously with an expired token.
  private refreshPromise: Promise<RefreshResult> | null = null;

  // Tracks whether the client has ever successfully obtained a real auth token.
  // Used to distinguish "user was never logged in" (don't dispatch session-expired)
  // from "user was logged in but session died" (dispatch session-expired).
  private hadAuthenticatedSession = false;

  private repeatedWrites = new RepeatedWrites();

  /**
   * Get authorization token from Supabase session.
   * Proactively refreshes expired tokens before returning them, and deduplicates
   * concurrent refresh attempts so only one refreshSession() call is in-flight.
   */
  private async getAuthToken(): Promise<string | null> {
    try {
      const supabase = createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        // No session from getSession() — this can happen when:
        // 1. The user genuinely isn't logged in
        // 2. The session is being loaded/refreshed asynchronously
        // 3. The stored session expired and getSession() cleared it
        // Try refreshSession() as a fallback — if a refresh_token exists in
        // storage, Supabase can mint a new access_token even when getSession()
        // returns null.
        const { token, unanswered } = await this.refreshToken(supabase);
        if (token) {
          return token;
        }
        // Both getSession and refresh failed — but this may simply mean the user
        // was never authenticated (no refresh_token in storage). Only dispatch
        // session-expired if we previously had a working session (i.e. the API
        // client had returned a real token before).
        if (this.hadAuthenticatedSession && !unanswered) {
          dispatchSessionExpired();
          this.hadAuthenticatedSession = false;
        }
        return null;
      }

      // We have a valid session — track that fact so we can detect expiry later
      this.hadAuthenticatedSession = true;

      // Check if the access token is expired (or within 60s of expiry)
      const expiresAt = session.expires_at; // unix seconds
      if (expiresAt && Date.now() / 1000 > expiresAt - 60) {
        // Token is expired or about to expire — refresh it
        const { token, unanswered } = await this.refreshToken(supabase);
        if (token) return token;
        // This one may have seconds left, and the server decides if it does.
        if (unanswered) return session.access_token;
        // Refresh failed for an expired token — session is dead
        dispatchSessionExpired();
        this.hadAuthenticatedSession = false;
        return null;
      }

      return session.access_token;
    } catch (error) {
      console.error('Failed to get auth token; sending the request unauthenticated:', error);
      return null;
    }
  }

  /**
   * Refresh the Supabase session, deduplicating concurrent calls.
   * The token is the new access_token, or null if refresh failed.
   */
  private async refreshToken(supabase: ReturnType<typeof createClient>): Promise<RefreshResult> {
    // If a refresh is already in-flight, wait for it instead of firing another
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    this.refreshPromise = (async () => {
      try {
        const {
          data: { session },
          error,
        } = await supabase.auth.refreshSession();
        if (error || !session) {
          // "Auth session missing!" is expected when the user was never logged in
          // (no refresh_token in storage). Only log as an error for genuine failures.
          const isExpected = error?.message?.includes('Auth session missing');
          if (!isExpected) {
            console.error('Session refresh failed:', error?.message || 'No session returned');
          }
          return { token: null, unanswered: isAuthRetryableFetchError(error) };
        }
        // Successful refresh — mark that we have an authenticated session
        this.hadAuthenticatedSession = true;
        return { token: session.access_token };
      } catch (err) {
        console.error('Session refresh threw:', err);
        return { token: null };
      } finally {
        // Clear the mutex after a short delay so back-to-back calls within the
        // same tick still coalesce, but subsequent calls after the refresh
        // completes will re-evaluate freshness.
        setTimeout(() => {
          this.refreshPromise = null;
        }, 500);
      }
    })();

    return this.refreshPromise;
  }

  /**
   * Make HTTP request
   */
  private async request<T>(
    method: string,
    endpoint: string,
    data?: unknown,
    options?: APIRequestOptions,
    isRetry = false,
  ): Promise<T> {
    // Ensure endpoint starts with a slash
    const normalizedEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
    // The operating manual has a separate Edge Function but shares session refresh and errors.
    const base = normalizedEndpoint.startsWith('/operating-manual/')
      ? `${supabaseUrl}/functions/v1`
      : this.baseURL;
    const url = `${base}${normalizedEndpoint}`;
    const {
      retryTransientFailures = method === 'GET',
      accessToken: suppliedToken,
      ...fetchOptions
    } = options ?? {};
    // A supplied token means the caller has one already and must not touch the
    // auth lock — see `accessToken` on APIRequestOptions.
    const token = suppliedToken ?? (await this.getAuthToken());

    // No session => NO Authorization header, rather than the public anon key.
    //
    // The anon key was never a credential: it ships in the browser bundle, and
    // since PR #207 removed the last server branch that accepted it as auth
    // (`fna-auth.ts`), every authenticated route rejects it. Sending it changed
    // nothing except to disguise "not logged in" as "authenticated with a
    // useless token" — which is how `communication/api.ts`'s file upload came
    // to POST the anon key at a `requireAuth, requireAdmin` route and appear to
    // be wired up while never once succeeding.
    //
    // Public routes (quote-request, contact-form, consultation, the health
    // probes) require no bearer at all, and `verify_jwt = false` means the
    // gateway does not demand one either, so omitting it is safe for them.
    const headers: HeadersInit = {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...fetchOptions.headers,
    };

    const config: RequestInit = {
      method,
      headers,
      ...fetchOptions,
    };

    if (data && (method === 'POST' || method === 'PUT' || method === 'PATCH')) {
      if (data instanceof FormData) {
        config.body = data;
        // Remove Content-Type to let browser set boundary
        // We cast to any/Record to manipulate the headers object
        if (
          headers &&
          typeof headers === 'object' &&
          !Array.isArray(headers) &&
          !(headers instanceof Headers)
        ) {
          delete (headers as Record<string, string>)['Content-Type'];
        }
      } else {
        config.body = JSON.stringify(data);
      }
    }

    // Retry logic for network errors
    const maxRetries = retryTransientFailures ? 3 : 0;
    const baseDelay = 1000;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        // Only the last attempt's network failure is worth an issue report;
        // see fetchRetryOwnership.ts.
        setRetriedByCaller(config, attempt < maxRetries);
        const response = await fetch(url, config);

        // Handle 204 No Content
        if (response.status === 204) {
          return {} as T;
        }

        // Handle 401 Unauthorized - Attempt Refresh & Retry (only on first attempt).
        // Skipped for a supplied token: refreshing is an auth call, which is
        // exactly what such a caller is avoiding.
        if (response.status === 401 && !suppliedToken && !isRetry && attempt === 0) {
          const supabase = createClient();
          const { token: freshToken, unanswered } = await this.refreshToken(supabase);

          if (freshToken) {
            return this.request<T>(method, endpoint, data, options, true);
          }
          if (unanswered) throw new APIError(NETWORK_ERROR_MESSAGE, 0, 'NETWORK_ERROR');
          // Refresh failed on a 401 — session is confirmed dead
          dispatchSessionExpired();
        }

        // Handle non-JSON responses (like file downloads)
        const contentType = response.headers.get('content-type');
        const isJson = contentType?.includes('application/json');

        if (!isJson) {
          if (!response.ok) {
            const textResponse = await response.text();
            // Extract a clean error message instead of dumping raw HTML
            const isCloudflareError =
              textResponse.includes('cloudflare') || textResponse.includes('cf-error');
            const cleanMessage = isCloudflareError
              ? `Server temporarily unavailable (Cloudflare ${response.status}). Please try again.`
              : `Server returned ${response.status}: ${response.statusText}`;
            throw new APIError(
              cleanMessage,
              response.status,
              isCloudflareError ? 'CLOUDFLARE_ERROR' : 'NON_JSON_ERROR',
              { responseText: textResponse.substring(0, 200) },
            );
          }
          return response as unknown as T; // Return raw Response for file downloads
        }

        // Try to parse JSON response
        let responseData;
        try {
          responseData = await response.json();
        } catch (jsonError) {
          // If JSON parsing fails, throw a more helpful error
          throw new APIError(
            `Failed to parse server response as JSON`,
            response.status,
            'JSON_PARSE_ERROR',
            { originalError: jsonError },
          );
        }

        if (!response.ok) {
          if (!suppliedToken && refusesAccount(response.status, responseData?.code)) {
            window.dispatchEvent(
              new CustomEvent(ACCOUNT_REFUSED_EVENT, { detail: responseData.code }),
            );
          }
          const errorMessage =
            responseData?.error ||
            responseData?.message ||
            `${response.status} ${response.statusText}`;
          // What was wrong with a request helps the person who made it. The detail
          // of a server failure is for the log.
          const details = response.status < 500 && responseData?.details;
          const fullMessage = details
            ? `${errorMessage}\n\nDetails: ${typeof details === 'string' ? details.substring(0, 200) : JSON.stringify(details).substring(0, 200)}`
            : errorMessage;

          throw new APIError(fullMessage, response.status, responseData?.code, responseData);
        }

        return responseData as T;
      } catch (error) {
        // If it's a network error (TypeError) and we haven't exhausted retries, wait and retry
        // Don't retry if it's an APIError (already processed response) unless it's a transient server error
        // Each browser words this differently ("Failed to fetch", "Load failed",
        // "NetworkError when attempting to fetch resource."), and all of them
        // are retried. Matching Chromium's wording alone left Safari and
        // Firefox with one attempt, while the issue reporter was still told
        // that attempt would be retried.
        const isNetworkError = error instanceof TypeError && isNetworkFailure(error);
        const isServerBusy =
          error instanceof APIError &&
          (error.statusCode === 500 ||
            error.statusCode === 502 ||
            error.statusCode === 503 ||
            error.statusCode === 504);

        if ((isNetworkError || isServerBusy) && attempt < maxRetries) {
          const delay = baseDelay * Math.pow(2, attempt); // Exponential backoff
          await new Promise((resolve) => setTimeout(resolve, delay));
          continue;
        }

        // If we've exhausted retries or it's a different error, throw
        if (error instanceof APIError) {
          throw error;
        }

        // Network error or other unexpected error. A write may have been done all
        // the same, and pressing the button again would do it twice.
        throw new APIError(
          method === 'GET'
            ? NETWORK_ERROR_MESSAGE
            : 'The connection dropped before an answer came back. This may have gone through, so check before you try again.',
          0,
          'NETWORK_ERROR',
          error, // Pass original error as details
        );
      }
    }

    // Should be unreachable
    throw new Error('Request failed after retries');
  }

  /**
   * Session JWT for authenticated Edge Function calls, or `null` when there is
   * no session.
   *
   * Returns `null` rather than the public anon key on purpose (see the note in
   * `request`). Callers must omit the Authorization header when this is null;
   * sending `Bearer null` — or the anon key — produces the same 401 with a
   * worse trail.
   */
  async getAccessToken(): Promise<string | null> {
    return this.getAuthToken();
  }

  /**
   * GET request
   */
  async get<T>(endpoint: string, options?: APIRequestOptions): Promise<T> {
    return this.request<T>('GET', endpoint, undefined, options);
  }

  /**
   * Every write: a second press of a button that is still waiting for its
   * answer gets that answer, and nothing is sent again (repeatedWrite.ts).
   */
  private async write<T>(
    method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    endpoint: string,
    data?: unknown,
    options?: APIRequestOptions,
  ): Promise<T> {
    const send = () => this.request<T>(method, endpoint, data, options);
    // One that can be called off belongs to whoever sent it.
    if (options?.signal) return send();
    return this.repeatedWrites.once(endpoint, describeWrite(method, data, options), send);
  }

  /**
   * POST request
   */
  async post<T>(endpoint: string, data?: unknown, options?: APIRequestOptions): Promise<T> {
    return this.write<T>('POST', endpoint, data, options);
  }

  /**
   * PUT request
   */
  async put<T>(endpoint: string, data?: unknown, options?: APIRequestOptions): Promise<T> {
    return this.write<T>('PUT', endpoint, data, options);
  }

  /**
   * PATCH request
   */
  async patch<T>(endpoint: string, data?: unknown, options?: APIRequestOptions): Promise<T> {
    return this.write<T>('PATCH', endpoint, data, options);
  }

  /**
   * DELETE request
   */
  async delete<T>(endpoint: string, options?: APIRequestOptions): Promise<T> {
    return this.write<T>('DELETE', endpoint, undefined, options);
  }
}

// Export singleton instance
export const api = new APIClient();

// Export alias for compatibility
export { APIError as APIClientError };
