// @vitest-environment node
// Keep the SDK's query and storage builders. Only the network is local.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseWillFiles, willFilePath } from '../wills/will-files.ts';
import { createSupabaseSavedAnswers } from '../wills/saved-answers.ts';
import {
  createSupabaseFundStore,
  fundFromRow,
  serviceClient,
  type FundRow,
} from '../funds/fund-store.ts';
import { createSupabaseDraftStore } from '../funds/draft-store.ts';
import type { FundDraft } from '../../../shared/funds/draft.ts';
import { listLibraryFundNames } from '../server/fund-library-names.ts';

const endpoint = 'https://service.example.invalid';
const transport = vi.fn<typeof fetch>();

beforeEach(() => {
  transport.mockReset();
  const env: Record<string, string> = { SUPABASE_URL: endpoint, SUPABASE_SERVICE_ROLE_KEY: 'test' };
  vi.stubGlobal('Deno', { env: { get: (name: string) => env[name] } });
  vi.stubGlobal('fetch', transport);
});
afterEach(() => vi.unstubAllGlobals());

function call(index = 0) {
  const [target, options] = transport.mock.calls[index];
  const url = new URL(String(target));
  expect(url.origin).toBe(endpoint);
  return { url, query: url.searchParams, options };
}

describe('the will builder’s private files', () => {
  const path = willFilePath('owner', 'will-1', 'issued');
  const files = createSupabaseWillFiles();
  const bytes = new TextEncoder().encode('%PDF-local-example');

  it('stores the original once and retrieves the same bytes from that owner’s folder', async () => {
    transport
      .mockResolvedValueOnce(Response.json({ Key: path }))
      .mockResolvedValueOnce(new Response(bytes));
    await files.put(path, bytes);
    await expect(files.get(path)).resolves.toEqual(bytes);
    const put = call();
    expect(put.url.pathname).toBe('/storage/v1/object/wills/owner/will-1/issued.pdf');
    expect(new Headers(put.options?.headers).get('x-upsert')).toBe('false');
    expect(put.options?.body).toEqual(bytes);
    expect(call(1).url.pathname).toBe(put.url.pathname);
  });

  it('removes only the selected path from the private bucket', async () => {
    transport.mockResolvedValueOnce(Response.json([]));
    await files.remove(path);
    const { url, options } = call();
    expect(url.pathname).toBe('/storage/v1/object/wills');
    expect(options?.method).toBe('DELETE');
    expect(JSON.parse(String(options?.body))).toEqual({ prefixes: [path] });
  });

  it.each(['put', 'get', 'remove'] as const)('propagates a refused %s', async (action) => {
    transport.mockResolvedValueOnce(Response.json({ message: 'denied' }, { status: 403 }));
    const attempt = action === 'put' ? files.put(path, bytes) : files[action](path);
    await expect(attempt).rejects.toThrow(/Could not .*will's file/);
  });

  it('checks only the caller’s draft answers before offering to resume', async () => {
    transport.mockResolvedValueOnce(Response.json([]));
    await expect(createSupabaseSavedAnswers().get('owner')).resolves.toBeNull();
    const { url, query } = call();
    expect(url.pathname).toBe('/rest/v1/will_questionnaires');
    expect(query.get('user_id')).toBe('eq.owner');
    expect(query.get('select')).toBe('answers,updated_at');
  });
});

describe('fund library records', () => {
  const row = {
    id: 'one',
    name: 'Balanced',
    equity: '62.5',
    annual_cost: '1.25',
    return_1y: '-2.5',
    archived_at: null,
    updated_at: '2026-12-15T12:30:00Z',
  };

  it('offers a provider statement the funds not archived, without incomplete names', async () => {
    transport.mockResolvedValueOnce(
      Response.json([{ id: 'one', name: 'Balanced' }, { id: 'two' }]),
    );
    await expect(listLibraryFundNames()).resolves.toEqual([{ id: 'one', name: 'Balanced' }]);
    const { url, query } = call();
    expect(url.pathname).toBe('/rest/v1/funds');
    expect(query.get('select')).toBe('id,name');
    expect(query.get('archived_at')).toBe('is.null');
    expect(query.get('order')).toBe('name.asc,id.asc');
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('offers a statement every fund of a library of over 2,000', async () => {
    const all = Array.from({ length: 2100 }, (_, i) => ({ id: `f${i}`, name: `Fund ${i}` }));
    transport.mockImplementation(async (target) => {
      const query = new URL(String(target)).searchParams;
      const from = Number(query.get('offset'));
      return Response.json(all.slice(from, from + Number(query.get('limit'))));
    });
    await expect(listLibraryFundNames()).resolves.toEqual(all);
    expect(transport).toHaveBeenCalledTimes(3);
  });

  it('surfaces a library read failure', async () => {
    transport.mockResolvedValueOnce(Response.json({ message: 'denied' }, { status: 403 }));
    await expect(listLibraryFundNames()).rejects.toThrow(/could not be read/);
  });

  it('returns exactly one page, preserving fractional costs and negative returns', async () => {
    transport.mockResolvedValueOnce(Response.json([row, { ...row, id: 'two' }]));
    const page = await createSupabaseFundStore().list({ q: 'balanced', limit: 1 });
    expect(page).toMatchObject({
      funds: [{ id: 'one', annualCost: 1.25, mix: { equity: 62.5 }, returns: { y1: -2.5 } }],
      truncated: true,
    });
    const { query } = call();
    expect(query.get('limit')).toBe('2');
    expect(query.get('archived_at')).toBe('is.null');
  });

  it('approves a draft in one database step, over the fund as it was read', async () => {
    transport.mockResolvedValueOnce(Response.json('changed'));
    const fund = fundFromRow(row as FundRow);
    const draft = { id: 'd1', fund } as FundDraft;
    const store = createSupabaseDraftStore(() => serviceClient());
    await expect(store.approve(draft, fund, 'owner-1')).resolves.toBe('changed');
    const { url, options } = call();
    expect(url.pathname).toBe('/rest/v1/rpc/approve_fund_draft');
    const body = JSON.parse(String(options?.body));
    expect(body).toMatchObject({
      p_draft_id: 'd1',
      p_seen_updated_at: row.updated_at,
      p_user_id: 'owner-1',
      p_fund: { name: 'Balanced', name_key: 'balanced', annual_cost: 1.25 },
    });
    expect(body.p_fund).not.toHaveProperty('archived_at');
    expect(transport).toHaveBeenCalledTimes(1);
  });
});
