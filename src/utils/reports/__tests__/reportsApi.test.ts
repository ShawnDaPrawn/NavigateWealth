/**
 * reportsApi calls the reports function with the session's token, and reads
 * the file name and the stored copy's id from the headers the function
 * exposes to the browser.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const token = vi.hoisted(() => ({ value: 'token' as string | null }));
vi.mock('../../api/client', () => ({
  api: { getAccessToken: () => Promise.resolve(token.value) },
}));

import { REPORTS_BASE_URL, ReportsApiError, reportsApi } from '../reportsApi';

const fetchMock = vi.fn();

beforeEach(() => {
  token.value = 'token';
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('reportsApi.makePolicySummary', () => {
  it('posts to the reports function and returns the file', async () => {
    fetchMock.mockResolvedValue(
      new Response('%PDF-', {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': 'attachment; filename="Policy_summary_Thandi_2026-12-16.pdf"',
          'X-Document-Id': 'doc_1',
        },
      }),
    );
    const file = await reportsApi.makePolicySummary('client 1');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    // The function's base URL already ends in /reports; Supabase hands the
    // function /reports/policy-summary/…, the route app.ts registers.
    expect(url).toBe(`${REPORTS_BASE_URL}/policy-summary/client%201`);
    expect(url.endsWith('/functions/v1/reports/policy-summary/client%201')).toBe(true);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer token');
    expect(file.fileName).toBe('Policy_summary_Thandi_2026-12-16.pdf');
    expect(file.documentId).toBe('doc_1');
    expect(await file.blob.text()).toBe('%PDF-');
  });

  it('turns an error answer into a ReportsApiError with its message', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: 'No such client', code: 'NOT_FOUND' }), {
        status: 404,
      }),
    );
    const error = await reportsApi.makePolicySummary('client-1').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ReportsApiError);
    expect((error as ReportsApiError).message).toBe('No such client');
    expect((error as ReportsApiError).code).toBe('NOT_FOUND');
  });

  it('asks nothing without a session', async () => {
    token.value = null;
    await expect(reportsApi.makePolicySummary('client-1')).rejects.toMatchObject({
      status: 401,
      code: 'AUTH_REQUIRED',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('reportsApi.proceedsOnDeath', () => {
  it('reads the estate figures for one client', async () => {
    const estate = { proceeds: [], totals: { all: 0 } };
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ estate }), { status: 200 }));
    expect(await reportsApi.proceedsOnDeath('client-1')).toEqual(estate);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${REPORTS_BASE_URL}/proceeds/client-1`);
    expect(url.endsWith('/functions/v1/reports/proceeds/client-1')).toBe(true);
    expect(init.method).toBeUndefined();
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer token');
  });

  it('turns a refusal into a ReportsApiError', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: 'Forbidden', code: 'FORBIDDEN' }), { status: 403 }),
    );
    await expect(reportsApi.proceedsOnDeath('client-1')).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
  });
});
