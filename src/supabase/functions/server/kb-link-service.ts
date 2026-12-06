/**
 * Linked knowledge entries — keeping a `link` KB entry's copy of another
 * site's page current.
 *
 * A link entry's `content` is the text of the page as last fetched. Vasco and
 * the adviser assistant retrieve that copy, so a site that is slow or down at
 * question time costs nothing. When a refresh fails, the previous copy stays
 * in use and the entry records the error for the Knowledge tab to show.
 *
 * Refreshes happen when the entry is saved, when an admin presses "Refresh
 * now", and from the daily scheduled job for entries whose
 * `refreshIntervalDays` has elapsed (supabase/migrations/20261202113850_kb_link_refresh_job.sql).
 */

import * as kbService from './kb-service.ts';
import { fetchLinkedSource, LinkFetchError } from './kb-link-fetcher.ts';
import { syncKnowledgeEntry } from './vasco-rag-service.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { getErrMsg } from './shared-logger-utils.ts';

const log = createModuleLogger('kb-link-service');

const DAY_MS = 24 * 60 * 60 * 1000;
/** Pages fetched per scheduled call — each can take a few seconds. */
const REFRESH_BATCH = 5;
/** A failed fetch is retried the next day, not on every scheduled call. */
const RETRY_AFTER_FAILURE_MS = DAY_MS;

export interface IndexOutcome {
  indexed: boolean;
  chunkCount: number;
  error?: string;
}

export interface LinkRefreshResult {
  entry: kbService.KBEntry;
  /** Whether the page was fetched. False keeps the previous copy in use. */
  ok: boolean;
  /** The page text differs from the previous copy. */
  changed: boolean;
  error?: string;
  index?: IndexOutcome;
}

/** What to store on the entry after a successful fetch. */
export async function fetchForEntry(url: string): Promise<{
  content: string;
  pageTitle: string | null;
  state: kbService.KBLinkState;
}> {
  const fetched = await fetchLinkedSource(url);
  return {
    content: fetched.text,
    pageTitle: fetched.title,
    state: {
      lastFetchedAt: new Date().toISOString(),
      fetchStatus: 'ok',
      fetchError: undefined,
      fetchedContentType: fetched.contentType,
    },
  };
}

/** The message an admin sees for a fetch that failed. */
export function fetchErrorMessage(err: unknown): string {
  return err instanceof LinkFetchError ? err.message : 'The page could not be fetched.';
}

async function syncQuietly(entry: kbService.KBEntry): Promise<IndexOutcome> {
  try {
    return await syncKnowledgeEntry(entry);
  } catch (err) {
    const message = getErrMsg(err);
    log.error('Linked page fetched but could not be indexed', { id: entry.id, error: message });
    return { indexed: false, chunkCount: 0, error: message };
  }
}

/**
 * Re-fetch one link entry now. Never throws for a fetch failure: the failure
 * is recorded on the entry and the previous copy keeps being used.
 */
export async function refreshLinkEntry(entry: kbService.KBEntry): Promise<LinkRefreshResult> {
  if (entry.type !== 'link' || !entry.sourceUrl) {
    return { entry, ok: false, changed: false, error: 'This entry is not a linked web page.' };
  }

  try {
    const { content, state } = await fetchForEntry(entry.sourceUrl);
    const changed = content !== entry.content;
    const updated = await kbService.updateEntry(entry.id, changed ? { content } : {}, state);
    if (!updated) return { entry, ok: false, changed: false, error: 'Entry not found' };
    // Unchanged text is a hash comparison inside the sync, not an embedding call.
    const index = updated.status === 'active' ? await syncQuietly(updated) : undefined;
    if (index && !index.indexed) {
      // The new text is saved but the assistants still have the old passages.
      // Recording it as a failure shows the admin and retries it tomorrow,
      // rather than calling it current until the next full interval.
      const marked = await kbService.updateEntry(
        entry.id,
        {},
        {
          fetchStatus: 'error',
          fetchError: `Fetched, but could not be indexed${index.error ? `: ${index.error}` : ''}`,
        },
      );
      log.warn('Linked page fetched but not indexed', { id: entry.id, error: index.error });
      return { entry: marked ?? updated, ok: true, changed, index };
    }
    log.info('Linked page refreshed', { id: entry.id, changed });
    return { entry: updated, ok: true, changed, index };
  } catch (err) {
    const error = fetchErrorMessage(err);
    log.warn('Linked page refresh failed', {
      id: entry.id,
      url: entry.sourceUrl,
      error: getErrMsg(err),
    });
    const updated = await kbService.updateEntry(
      entry.id,
      {},
      { lastFetchedAt: new Date().toISOString(), fetchStatus: 'error', fetchError: error },
    );
    return { entry: updated ?? entry, ok: false, changed: false, error };
  }
}

/** Is this live link entry due for its scheduled re-fetch? */
export function isRefreshDue(entry: kbService.KBEntry, now = Date.now()): boolean {
  if (entry.type !== 'link' || entry.status !== 'active' || !entry.sourceUrl) return false;
  const days = entry.refreshIntervalDays ?? 0;
  if (days <= 0) return false;
  if (!entry.lastFetchedAt) return true;
  const last = Date.parse(entry.lastFetchedAt);
  if (!Number.isFinite(last)) return true;
  const wait =
    entry.fetchStatus === 'error' ? Math.min(RETRY_AFTER_FAILURE_MS, days * DAY_MS) : days * DAY_MS;
  return now - last >= wait;
}

export interface DueRefreshRun {
  refreshed: number;
  changed: number;
  failed: number;
  /** Due entries left for the next call. */
  remaining: number;
  errors: Array<{ id: string; title: string; error: string }>;
}

/** Refresh up to REFRESH_BATCH due link entries, oldest first. */
export async function refreshDueLinks(limit = REFRESH_BATCH): Promise<DueRefreshRun> {
  const now = Date.now();
  const due = (await kbService.getAllEntries())
    .filter((e) => isRefreshDue(e, now))
    .sort((a, b) => (a.lastFetchedAt ?? '').localeCompare(b.lastFetchedAt ?? ''));

  const run: DueRefreshRun = { refreshed: 0, changed: 0, failed: 0, remaining: 0, errors: [] };
  for (const entry of due.slice(0, limit)) {
    const result = await refreshLinkEntry(entry);
    if (result.ok) {
      run.refreshed++;
      if (result.changed) run.changed++;
    } else {
      run.failed++;
      run.errors.push({ id: entry.id, title: entry.title, error: result.error ?? 'failed' });
    }
  }
  run.remaining = Math.max(0, due.length - limit);
  log.info('Scheduled link refresh', { ...run, errors: run.errors.length });
  return run;
}
