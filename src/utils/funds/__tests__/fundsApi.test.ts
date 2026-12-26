/**
 * fundsApi.byIds keeps each request within the funds function's id limit
 * (LIBRARY_IDS_LIMIT, 100; Codex review on #738): more ids go in batches and
 * the answers are merged, so a large group still resolves every fund.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const token = vi.hoisted(() => ({ value: 'token' as string | null }));
vi.mock('../../api/client', () => ({
  api: { getAccessToken: () => Promise.resolve(token.value) },
}));

import { fetchPublicFunds, fundsApi, FUNDS_BASE_URL } from '../fundsApi';

const fetchMock = vi.fn();

function idFor(n: number) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

beforeEach(() => {
  token.value = 'token';
  fetchMock.mockReset().mockImplementation((url: string) => {
    const ids = new URL(url).searchParams.get('ids')!.split(',');
    const funds = ids.map((id) => ({ id, name: `Fund ${id.slice(-3)}` }));
    return Promise.resolve(new Response(JSON.stringify({ funds, truncated: false })));
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fundsApi.byIds', () => {
  it('asks once for up to 100 ids', async () => {
    const ids = Array.from({ length: 100 }, (_, i) => idFor(i));
    const result = await fundsApi.byIds(ids);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.funds).toHaveLength(100);
  });

  it('splits more than 100 ids into batches and merges the funds', async () => {
    const ids = Array.from({ length: 250 }, (_, i) => idFor(i));
    const result = await fundsApi.byIds(ids);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (const [url] of fetchMock.mock.calls as [string][]) {
      expect(new URL(url).searchParams.get('ids')!.split(',').length).toBeLessThanOrEqual(100);
    }
    expect(result.funds.map((fund) => fund.id)).toEqual(ids);
    expect(result.truncated).toBe(false);
  });
});

describe('fundsApi.approveDrafts', () => {
  it('approves more than the function takes at once in batches, and adds up the answers', async () => {
    fetchMock.mockImplementation((_url: string, init: { body: string }) => {
      const { ids } = JSON.parse(init.body) as { ids: string[] };
      const refused = [{ id: ids[0], fund: 'One', reason: 'No.' }];
      return Promise.resolve(Response.json({ approved: ids.slice(1), refused }));
    });
    const answer = await fundsApi.approveDrafts(Array.from({ length: 450 }, (_, n) => idFor(n)));
    const sizes = fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body).ids.length);
    expect(sizes).toEqual([100, 100, 100, 100, 50]);
    expect(answer.approved).toHaveLength(445);
    expect(answer.refused.map((r) => r.id)).toEqual([0, 100, 200, 300, 400].map(idFor));
  });
});

describe('fundsApi.setWebsite', () => {
  it('sends a long choice in batches and adds up the answers', async () => {
    fetchMock.mockImplementation((_url: string, init: { body: string }) => {
      const { add = [], remove = [] } = JSON.parse(init.body);
      return Promise.resolve(
        Response.json({ added: add.length, removed: remove.length, refused: [] }),
      );
    });
    const add = Array.from({ length: 650 }, (_, n) => idFor(n));
    expect(await fundsApi.setWebsite({ add, remove: ['r'] })).toEqual({
      added: 650,
      removed: 1,
      refused: [],
    });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});

describe('fundsApi.importPlatform', () => {
  it('sends a long list in batches, classes no longer listed last, and adds up the answers', async () => {
    fetchMock.mockImplementation((_url: string, init: { body: string }) => {
      const { links = [], add = [], remove = [] } = JSON.parse(init.body);
      const answer = { added: add.length, linked: links.length, removed: remove.length };
      return Promise.resolve(
        Response.json({ ...answer, offWebsite: remove.length ? ['Old Fund'] : [], refused: [] }),
      );
    });
    const listed = Array.from({ length: 1250 }, (_, n) => ({ isin: String(n) })) as never[];
    const answer = await fundsApi.importPlatform({
      platform: 'Allan Gray',
      links: listed.slice(0, 150),
      add: listed,
      remove: ['x'],
    });
    expect(answer).toEqual({
      added: 1250,
      linked: 150,
      removed: 1,
      offWebsite: ['Old Fund'],
      refused: [],
    });
    const sent = fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body));
    expect(sent).toHaveLength(16);
    expect(sent.at(-1)).toEqual({ platform: 'Allan Gray', remove: ['x'] });
  });
});

describe('fund library', () => {
  const input = {
    name: 'Example Fund',
    manager: null,
    asisaCategory: null,
    isin: null,
    shareClass: null,
    currency: 'ZAR' as const,
    inceptionDate: null,
    mix: { equity: 60, bonds: 40, cash: 0, property: 0, other: 0 },
    annualCost: null,
    offshore: null,
    factSheetDate: null,
    factSheetUrl: null,
    returns: { y1: null, y3: null, y5: null, y10: null, si: null },
  };
  it('requests archived funds only when selected and encodes the full search phrase', async () => {
    const page = { funds: [], truncated: true };
    fetchMock.mockImplementation(() => Promise.resolve(Response.json(page)));
    await fundsApi.list();
    expect(fetchMock.mock.calls[0][0]).toBe(FUNDS_BASE_URL + '/library');
    expect(await fundsApi.list({ q: 'Income & Growth', includeArchived: true })).toEqual(page);
    const [url, init] = fetchMock.mock.calls[1];
    expect(Object.fromEntries(new URL(url).searchParams)).toEqual({
      q: 'Income & Growth',
      archived: '1',
    });
    expect(init).toEqual({ method: 'GET', headers: { Authorization: 'Bearer token' } });
  });

  it('sends authenticated JSON and clears the archive flag by default on update', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(Response.json({ fund: input })));
    await fundsApi.create(input);
    await fundsApi.update('fund/a', input, true);
    await fundsApi.update('fund/a', input);
    const headers = { Authorization: 'Bearer token', 'Content-Type': 'application/json' };
    expect(fetchMock.mock.calls[0]).toEqual([
      FUNDS_BASE_URL + '/library',
      { method: 'POST', headers, body: JSON.stringify(input) },
    ]);
    for (const [index, archived] of [true, false].entries()) {
      expect(fetchMock.mock.calls[index + 1]).toEqual([
        FUNDS_BASE_URL + '/library/fund%2Fa',
        { method: 'PUT', headers, body: JSON.stringify({ ...input, archived }) },
      ]);
    }
  });

  it('retains field errors from a rejected write and reports a non-JSON failure by status', async () => {
    const fields = { name: 'Name required' };
    fetchMock
      .mockResolvedValueOnce(
        Response.json({ error: 'Invalid', code: 'VALIDATION_FAILED', fields }, { status: 400 }),
      )
      .mockResolvedValueOnce(new Response('Unavailable', { status: 503 }));
    await expect(fundsApi.create({ ...input, name: '' })).rejects.toMatchObject({
      name: 'FundsApiError',
      code: 'VALIDATION_FAILED',
      message: 'Invalid',
      fields,
    });
    await expect(fundsApi.readFactSheet('abc')).rejects.toMatchObject({
      message: 'Request failed (503)',
      code: 'REQUEST_FAILED',
      status: 503,
    });
    expect(fetchMock.mock.calls[1][0]).toBe(FUNDS_BASE_URL + '/library/abc/read-fact-sheet');
  });

  it('does not request policy counts after a session expires', async () => {
    token.value = null;
    await expect(fundsApi.usage()).rejects.toMatchObject({ code: 'AUTH_REQUIRED', status: 401 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('new figures and the website', () => {
  const answerWith = (body: unknown, status = 200) =>
    fetchMock.mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify(body), { status })),
    );

  it('sends each request to its own route', async () => {
    answerWith({ approved: [], refused: [] });
    await fundsApi.drafts();
    await fundsApi.pasteFigures('isin, sheet_date');
    await fundsApi.approveDrafts(['d1']);
    await fundsApi.dismissDraft('d/1');
    await fundsApi.setWebsite({ add: ['f1'], remove: [] });
    expect(
      fetchMock.mock.calls.map(([url, init]) => [
        init.method,
        url.replace(FUNDS_BASE_URL, ''),
        init.body,
      ]),
    ).toEqual([
      ['GET', '/drafts', undefined],
      ['POST', '/drafts/paste', '{"text":"isin, sheet_date"}'],
      ['POST', '/drafts/approve', '{"ids":["d1"]}'],
      ['POST', '/drafts/d%2F1/dismiss', undefined],
      ['POST', '/website', '{"add":["f1"]}'],
    ]);
  });

  it('reads the public list without a session, and refuses an answer that is not one', async () => {
    token.value = null;
    answerWith({ funds: [{ id: 'f1' }] });
    expect(await fetchPublicFunds()).toEqual({ funds: [{ id: 'f1' }] });
    expect(fetchMock.mock.calls[0][1].headers).toBeUndefined();
    answerWith({ error: 'x' }, 500);
    await expect(fetchPublicFunds()).rejects.toThrow('The fund list did not load');
    answerWith({});
    await expect(fetchPublicFunds()).rejects.toThrow('The fund list did not load');
  });
});
