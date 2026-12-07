/**
 * An address with no article behind it is not an error of ours.
 *
 * `/resources/article/<anything>` is public, so crawlers and old links ask for
 * slugs that do not exist. Each 404 used to be logged with console.error, which
 * the issue reporter files; 57 of them reached the Issues screen as "Failed to
 * fetch article (404)".
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

vi.mock('../../../../utils/supabase/info', () => ({
  publicAnonKey: 'test-anon-key',
  supabaseUrl: 'https://test.supabase.co',
  projectId: 'test',
}));

import { useArticleBySlug } from '../useArticleBySlug';

describe('useArticleBySlug', () => {
  let errorLog: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows the not-found state for a 404 without logging an error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"error":"Not found"}', { status: 404 })),
    );

    const { result } = renderHook(() => useArticleBySlug('bWFya2V0cy'));

    await waitFor(() => expect(result.current.error).toBe('Failed to fetch article (404)'));
    expect(result.current.article).toBeNull();
    expect(result.current.isLoading).toBe(false);
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('still logs a server failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 500 })),
    );

    const { result } = renderHook(() => useArticleBySlug('a-real-article'));

    await waitFor(() => expect(result.current.error).toBe('Failed to fetch article (500)'));
    expect(errorLog).toHaveBeenCalledWith('useArticleBySlug error:', expect.any(Error));
  });
});
