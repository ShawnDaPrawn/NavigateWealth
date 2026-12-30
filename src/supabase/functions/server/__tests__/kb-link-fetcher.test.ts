/**
 * Linked knowledge sources (`kb-link-fetcher.ts`): the server fetches a page
 * an admin links to (e.g. the SARS income tax tables) and turns it into text.
 * Only `fetch` and the logger are mocked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const { validateLinkUrl, htmlToText, fetchLinkedSource, fetchLinkedBytes, LinkFetchError } =
  await import('../kb-link-fetcher.ts');

const fetchMock = vi.fn();
globalThis.fetch = fetchMock as unknown as typeof fetch;

function page(body: string, init: { status?: number; headers?: Record<string, string> } = {}) {
  return new Response(body, {
    status: init.status ?? 200,
    headers: { 'content-type': 'text/html; charset=utf-8', ...(init.headers ?? {}) },
  });
}

const SARS_LIKE = `<!doctype html><html><head><title>Rates of Tax for Individuals | South African Revenue Service</title>
<script>window.tracking = 'secret';</script><style>.x{}</style></head>
<body><header><nav><a href="/">Home</a><a href="/types-of-tax">Types of Tax</a></nav></header>
<main><h1>Rates of Tax for Individuals</h1>
<p>2027 tax year (1 March 2026 &ndash; 28 February 2027)</p>
<table><thead><tr><th>Taxable income (R)</th><th>Rates of tax (R)</th></tr></thead>
<tbody><tr><td>1 &ndash; 237 100</td><td>18% of taxable income</td></tr>
<tr><td>237 101 &ndash; 370 500</td><td>42 678 + 26% of taxable income above 237 100</td></tr></tbody></table>
<p>Tax rebates &amp; thresholds apply.</p></main>
<footer>Copyright SARS</footer></body></html>`;

beforeEach(() => fetchMock.mockReset());

describe('validateLinkUrl — the server only fetches public web pages', () => {
  it('accepts an https address and drops the fragment', () => {
    expect(validateLinkUrl(' https://www.sars.gov.za/tax-rates/#top ')).toBe(
      'https://www.sars.gov.za/tax-rates/',
    );
  });

  it.each([
    ['not a url', 'not a valid web address'],
    ['ftp://files.example.com/x', 'Only web pages'],
    ['https://user:pw@example.com/', 'username or password'],
    ['http://localhost:54321/functions', 'not a public website'],
    ['http://127.0.0.1/', 'not a public website'],
    ['http://169.254.169.254/latest/meta-data/', 'not a public website'],
    ['http://10.0.0.5/', 'not a public website'],
    ['http://192.168.1.1/', 'not a public website'],
    ['http://[::1]/', 'not a public website'],
    ['http://intranet/', 'not a public website'],
    ['http://db.internal/', 'not a public website'],
  ])('refuses %s', (raw, message) => {
    expect(() => validateLinkUrl(raw)).toThrow(message);
  });
});

describe('htmlToText — what the assistants get from a page', () => {
  it('keeps each tax bracket on one line with its rate, and drops scripts and site chrome', () => {
    const { text, title } = htmlToText(SARS_LIKE);
    expect(title).toBe('Rates of Tax for Individuals | South African Revenue Service');
    expect(text).toContain('Rates of Tax for Individuals');
    expect(text).toContain('Taxable income (R) | Rates of tax (R)');
    expect(text).toContain('1 – 237 100 | 18% of taxable income');
    expect(text).toContain('237 101 – 370 500 | 42 678 + 26% of taxable income above 237 100');
    expect(text).toContain('Tax rebates & thresholds apply.');
    expect(text).not.toContain('secret');
    expect(text).not.toContain('Types of Tax');
    expect(text).not.toContain('Copyright SARS');
  });

  it('decodes numeric entities', () => {
    expect(htmlToText('<p>R&#160;36&#x20;000 &#8211; per year</p>').text).toBe(
      'R 36 000 – per year',
    );
  });
});

describe('fetchLinkedSource', () => {
  it('fetches the page and returns its text and title', async () => {
    fetchMock.mockResolvedValue(page(SARS_LIKE));
    const r = await fetchLinkedSource('https://www.sars.gov.za/tax-rates/');
    expect(r.title).toContain('Rates of Tax');
    expect(r.contentType).toBe('text/html');
    expect(r.text).toContain('18% of taxable income');
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: 'manual' });
  });

  it('keeps the letters of a page written in the Windows alphabet', async () => {
    const text = '<p>' + 'R\u00e9sum\u00e9 of the rules for advisers. '.repeat(8) + '</p>';
    const bytes = Uint8Array.from(text, (c) => c.charCodeAt(0));
    fetchMock.mockResolvedValue(
      new Response(bytes, { headers: { 'content-type': 'text/html; charset=iso-8859-1' } }),
    );
    const read = await fetchLinkedSource('https://www.example.org/rules');
    expect(read.text).toContain('R\u00e9sum\u00e9 of the rules');
  });

  it('follows a redirect to another public page', async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(null, { status: 301, headers: { location: '/tax-rates/new/' } }),
      )
      .mockResolvedValueOnce(page(SARS_LIKE));
    const r = await fetchLinkedSource('https://www.sars.gov.za/tax-rates/');
    expect(r.finalUrl).toBe('https://www.sars.gov.za/tax-rates/new/');
  });

  it('refuses a redirect into a private network', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }),
    );
    await expect(fetchLinkedSource('https://example.com/')).rejects.toThrow('not a public website');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reports the status when the site answers with an error', async () => {
    fetchMock.mockResolvedValue(page('nope', { status: 404 }));
    await expect(fetchLinkedSource('https://example.com/gone')).rejects.toThrow('answered 404');
  });

  it('explains a page that only renders with JavaScript', async () => {
    fetchMock.mockResolvedValue(
      page('<html><body><div id="root"></div><script>app()</script></body></html>'),
    );
    await expect(fetchLinkedSource('https://example.com/spa')).rejects.toThrow('JavaScript');
  });

  it('refuses something that is not a page or a PDF', async () => {
    fetchMock.mockResolvedValue(
      new Response('binary', { headers: { 'content-type': 'image/png' } }),
    );
    await expect(fetchLinkedSource('https://example.com/logo.png')).rejects.toThrow('image/png');
  });

  it('refuses a page over the size cap without reading it', async () => {
    fetchMock.mockResolvedValue(
      page('x', { headers: { 'content-length': String(6 * 1024 * 1024) } }),
    );
    await expect(fetchLinkedSource('https://example.com/huge')).rejects.toThrow('too large');
  });

  it('turns a network failure into a message, not a stack trace', async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      throw new Error('getaddrinfo ENOTFOUND');
    }) as unknown as typeof fetch;
    const err = await fetchLinkedSource('https://example.com/').catch((e) => e);
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    expect(calls).toBe(1);
    expect(err).toBeInstanceOf(LinkFetchError);
    expect(err.message).toBe('The site could not be reached.');
  });
});

describe('fetchLinkedBytes — the checked download, for a caller that reads the file itself', () => {
  it('returns a PDF as it was served, after following a redirect', async () => {
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
    fetchMock
      .mockResolvedValueOnce(
        new Response(null, { status: 302, headers: { location: 'https://cdn.example.com/s.pdf' } }),
      )
      .mockResolvedValueOnce(new Response(pdf, { headers: { 'content-type': 'application/pdf' } }));
    const fetched = await fetchLinkedBytes('https://example.com/sheet');
    expect(fetched).toMatchObject({
      contentType: 'application/pdf',
      isPdf: true,
      finalUrl: 'https://cdn.example.com/s.pdf',
    });
    expect([...fetched.bytes]).toEqual([...pdf]);
  });

  it('asks the caller about every address before it is requested, redirects included', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: 'https://closed.example.com/s.pdf' },
      }),
    );
    const refusal = new Error('not this one');
    const beforeRequest = vi.fn(async (url: string) => {
      if (url.startsWith('https://closed.example.com/')) throw refusal;
    });
    await expect(fetchLinkedBytes('https://example.com/sheet', beforeRequest)).rejects.toBe(
      refusal,
    );
    expect(beforeRequest.mock.calls).toEqual([
      ['https://example.com/sheet'],
      ['https://closed.example.com/s.pdf'],
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('applies the same checks as a linked page', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { location: 'https://10.0.0.5/s.pdf' } }),
    );
    await expect(fetchLinkedBytes('https://example.com/sheet')).rejects.toBeInstanceOf(
      LinkFetchError,
    );
    fetchMock.mockResolvedValueOnce(
      page('x', { headers: { 'content-length': String(6 * 1024 * 1024) } }),
    );
    await expect(fetchLinkedBytes('https://example.com/huge')).rejects.toThrow('too large');
  });
});
