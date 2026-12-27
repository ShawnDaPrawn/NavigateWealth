/**
 * Formatting, reading-time estimation, email-tracking tokens and session flags.
 *
 * Split out of `ArticleDetailPage.tsx` (1,486 lines), which held the page, its
 * loading and error states, the share menu, the fallback article set and every
 * helper in one file. Each was already a self-contained function; only its
 * address changed.
 */
import { publicAnonKey } from '../../../utils/supabase/info';
import { API_CONFIG } from '../../../utils/api/config';

export function formatDate(date: string | Date, options?: Intl.DateTimeFormatOptions): string {
  try {
    const dateObj = typeof date === 'string' ? new Date(date) : date;
    if (isNaN(dateObj.getTime())) return 'Invalid date';
    const defaultOptions: Intl.DateTimeFormatOptions = {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      ...options,
    };
    return dateObj.toLocaleDateString('en-US', defaultOptions);
  } catch {
    return 'Invalid date';
  }
}

export function estimateReadingTime(html: string): number {
  const text = html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const words = text.split(' ').length;
  return Math.max(1, Math.ceil(words / 200));
}

// ---------------------------------------------------------------------------
// Local article type
// ---------------------------------------------------------------------------

export const EMAIL_TRACKING_PARAM = 'nt';

export function getEmailTrackingTokenFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const token = params.get(EMAIL_TRACKING_PARAM)?.trim();
  return token || null;
}

export function stripEmailTrackingTokenFromUrl(): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has(EMAIL_TRACKING_PARAM)) return;

  url.searchParams.delete(EMAIL_TRACKING_PARAM);
  const nextUrl = `${url.pathname}${url.search}${url.hash}`;
  window.history.replaceState(window.history.state, '', nextUrl);
}

export async function postArticleEmailEngagementEvent(
  event: 'open' | 'read',
  token: string,
): Promise<void> {
  await fetch(`${API_CONFIG.BASE_URL}/publications/email-engagement/${event}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${publicAnonKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ token }),
  });
}

export function getSessionFlag(key: string): boolean {
  try {
    return window.sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

export function setSessionFlag(key: string): void {
  try {
    window.sessionStorage.setItem(key, '1');
  } catch {
    // Ignore sessionStorage failures in private browsing / hardened environments.
  }
}
