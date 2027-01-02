import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request, routeRegistrations } from './helpers/contract-harness.ts';
import app from '../linkedin-routes.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../quality-issues-runtime-server.ts', () => ({ scheduleRuntimeServerIssue: vi.fn() }));
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  return { requireAdmin: makeRoleGate(['admin'], 'ADMIN_REQUIRED') };
});

const http = vi.fn<typeof fetch>();
const env = new Map<string, string>();
const redirectUri = 'https://admin.example.test/connect?channel=linkedin';
const accessToken = 'test-access';
const tokenKey = 'linkedin:token:editor';
const personUrn = 'urn:li:person:demo';
const now = '2026-02-03T10:00:00.000Z';
const expiresAt = '2026-02-03T11:00:00.000Z';
const token = { access_token: accessToken, expires_in: 3600, scope: 'w_member_social' };
const profile = { id: 'demo', localizedFirstName: 'Test', localizedLastName: 'Editor' };
const text = 'A sample market update';
const url = 'https://site.example.test/news';
const imageUrl = 'https://site.example.test/photo.png';
const inner = 'http://169.254.169.254/latest/meta-data/';
const posts = 'https://api.linkedin.com/rest/posts';
const me = 'https://api.linkedin.com/v2/me';
const postId = 'urn:li:share:demo';
const created = () => new Response(null, { status: 201, headers: { 'X-RestLi-Id': postId } });
const failure = () => new Response('Rejected', { status: 403 });
function reply(...responses: Response[]) {
  for (const response of responses) http.mockResolvedValueOnce(response);
}
const jsonBody = (index: number) => JSON.parse(String(http.mock.calls[index][1]?.body));

beforeEach(() => {
  kvStore.clear();
  env.set('LINKEDIN_CLIENT_ID', 'test-client');
  env.set('LINKEDIN_CLIENT_SECRET', 'test-secret');
  vi.stubGlobal('Deno', { env });
  vi.stubGlobal('fetch', http.mockReset());
  vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(new Date(now));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function call(path: string, body?: unknown, status = 200, user = 'editor') {
  const method = body === undefined ? 'GET' : 'POST';
  const res = await request(app, path, { user, body, method });
  const result = await res.json();
  expect(res.status, path).toBe(status);
  if (status === 200) expect(result.success).toBe(true);
  return status === 200 ? result.data : result;
}
async function authorize() {
  const { authUrl } = await call('/auth-url?redirectUri=' + encodeURIComponent(redirectUri));
  return new URL(authUrl);
}
async function callbackInput() {
  const auth = await authorize();
  return { code: 'sample-code', state: auth.searchParams.get('state'), redirectUri };
}

const routes = new Map(routeRegistrations(app).map((r) => [r.method + ' ' + r.path, r]));
it.each([...routes.values()])(
  'protects $method $path before contacting LinkedIn',
  async ({ path, method }) => {
    expect((await request(app, path, { method, auth: false })).status).toBe(401);
    expect((await request(app, path, { method, as: 'client' })).status).toBe(403);
    expect(http).not.toHaveBeenCalled();
    expect(kvStore.size).toBe(0);
  },
);

describe('LinkedIn connections', () => {
  it('binds authorization to one editor, consumes state once and keeps tokens out of status', async () => {
    const auth = await authorize();
    expect(auth.origin + auth.pathname).toBe('https://www.linkedin.com/oauth/v2/authorization');
    const state = auth.searchParams.get('state');
    expect(Object.fromEntries(auth.searchParams)).toEqual({
      client_id: 'test-client',
      response_type: 'code',
      scope: token.scope,
      redirect_uri: redirectUri,
      state: expect.any(String),
    });
    const storedState = kvStore.get('linkedin:state:' + state);
    expect(storedState).toEqual({ userId: 'editor', redirectUri, createdAt: now });
    const input = { code: 'demo+code', state, redirectUri };
    const refreshed = { ...token, refresh_token: 'test-refresh', refresh_token_expires_in: 7200 };
    reply(Response.json(refreshed), Response.json(profile));
    const status = await call('/callback', input);
    const identity = { personUrn, profileName: 'Test Editor' };
    expect(status).toEqual({ connected: true, ...identity, connectedAt: now, expiresAt });
    const [endpoint, exchange] = http.mock.calls[0];
    expect(endpoint).toBe('https://www.linkedin.com/oauth/v2/accessToken');
    expect(exchange?.method).toBe('POST');
    expect(Object.fromEntries(new URLSearchParams(String(exchange?.body)))).toEqual({
      grant_type: 'authorization_code',
      code: input.code,
      client_id: 'test-client',
      client_secret: 'test-secret',
      redirect_uri: redirectUri,
    });
    expect(http).toHaveBeenLastCalledWith(me, { headers: { Authorization: 'Bearer test-access' } });
    expect(kvStore.get(tokenKey)).toMatchObject({
      accessToken,
      refreshToken: 'test-refresh',
      refreshTokenExpiresAt: '2026-02-03T12:00:00.000Z',
    });
    expect((await call('/callback', input, 400)).code).toBe('LINKEDIN_STATE_INVALID');
    expect(http).toHaveBeenCalledTimes(2);
    expect(await call('/status')).toEqual(status);
    expect(await call('/status', undefined, 200, 'other')).toEqual({ connected: false });
    await call('/disconnect', {});
    expect(kvStore.has(tokenKey)).toBe(false);
    expect(await call('/status')).toEqual({ connected: false });
  });

  it('rejects missing redirects, incomplete configuration and expired state before exchange', async () => {
    await call('/auth-url', undefined, 400);
    const input = await callbackInput();
    vi.setSystemTime(Date.now() + 600001);
    expect((await call('/callback', input, 400)).code).toBe('LINKEDIN_STATE_EXPIRED');
    expect(kvStore.size).toBe(0);
    env.delete('LINKEDIN_CLIENT_SECRET');
    expect((await call('/callback', await callbackInput(), 500)).code).toBe(
      'LINKEDIN_CONFIG_ERROR',
    );
    env.delete('LINKEDIN_CLIENT_ID');
    expect((await call('/auth-url?redirectUri=/done', undefined, 500)).code).toBe(
      'LINKEDIN_CONFIG_ERROR',
    );
    expect(http).not.toHaveBeenCalled();
  });

  it('leaves no connection after a rejected exchange', async () => {
    const input = await callbackInput();
    reply(failure());
    expect((await call('/callback', input, 502)).code).toBe('LINKEDIN_TOKEN_ERROR');
    expect(kvStore.size).toBe(0);
    expect(http).toHaveBeenCalledOnce();
  });

  it('keeps a usable author identifier when the profile has no name', async () => {
    reply(Response.json(token), Response.json({ id: 'demo' }));
    const connected = await call('/callback', await callbackInput());
    expect(connected).toMatchObject({ personUrn, profileName: 'LinkedIn User' });
  });

  it.each(['denied', 'offline'])(
    'recovers a profile on first share after a %s lookup',
    async (reason) => {
      reply(Response.json(token));
      if (reason === 'denied') reply(failure());
      else http.mockRejectedValueOnce(new Error('offline'));
      const status = await call('/callback', await callbackInput());
      expect(status).toMatchObject({ personUrn: '', profileName: 'LinkedIn User' });
      reply(failure());
      expect((await call('/share/text', { text }, 502)).code).toBe('LINKEDIN_PROFILE_REQUIRED');
      expect(http).toHaveBeenCalledTimes(3);
      const name = reason === 'offline' ? {} : { localizedFirstName: 'Test' };
      reply(Response.json({ id: 'demo', ...name }), created());
      expect(await call('/share/text', { text })).toEqual({ postId });
      expect(jsonBody(4).author).toBe(personUrn);
      const profileName = reason === 'offline' ? 'LinkedIn User' : 'Test';
      expect(await call('/status')).toMatchObject({ personUrn, profileName });
    },
  );

  it('does not restore a disconnected account after an in-flight profile lookup', async () => {
    kvStore.set(tokenKey, { accessToken, expiresAt, personUrn: '' });
    http.mockImplementationOnce(async () => {
      await call('/disconnect', {});
      return Response.json(profile);
    });
    reply(failure());
    await request(app, '/share/text', { user: 'editor', method: 'POST', body: { text } });
    expect(http.mock.calls[0][0]).toBe(me);
    expect(kvStore.has(tokenKey)).toBe(false);
    expect(await call('/status')).toEqual({ connected: false });
  });

  it('prevents posts without a connection or after token expiry', async () => {
    expect((await call('/share/text', { text }, 401)).code).toBe('LINKEDIN_NOT_CONNECTED');
    kvStore.set(tokenKey, { personUrn, expiresAt, accessToken });
    vi.setSystemTime(new Date(expiresAt).getTime() + 1);
    expect(await call('/status')).toEqual({ connected: false });
    expect((await call('/share/text', { text }, 401)).code).toBe('LINKEDIN_TOKEN_EXPIRED');
    expect(http).not.toHaveBeenCalled();
  });
});

describe('LinkedIn publishing', () => {
  const uploadUrl = 'https://uploads.example.test/signed';
  const image = 'urn:li:image:demo';
  const init = () => Response.json({ value: { image, uploadUrl } });
  const bytes = Uint8Array.of(137, 80, 78, 71);
  const download = () => new Response(bytes);
  beforeEach(() => {
    kvStore.set(tokenKey, { personUrn, accessToken, expiresAt });
  });

  it.each([
    ['/callback', { code: '', state: 'none', redirectUri }],
    ['/share/text', { text: 'x'.repeat(3001) }],
    ['/share/article', { text, url: 'invalid' }],
    ['/share/image', { text, imageUrl, visibility: 'PRIVATE' }],
  ] as const)('validates %s before contacting the provider', async (path, body) => {
    expect((await call(path, body, 400)).code).toBe('VALIDATION_ERROR');
    expect(http).not.toHaveBeenCalled();
  });

  it('defaults text to public and passes the provider ID back to the editor', async () => {
    reply(created());
    expect(await call('/share/text', { text })).toEqual({ postId });
    const [endpoint, options] = http.mock.calls[0];
    expect(endpoint).toBe(posts);
    expect(options).toMatchObject({
      method: 'POST',
      headers: {
        Authorization: 'Bearer test-access',
        'LinkedIn-Version': expect.any(String),
        'X-Restli-Protocol-Version': '2.0.0',
      },
    });
    expect(jsonBody(0)).toEqual({
      author: personUrn,
      commentary: text,
      visibility: 'PUBLIC',
      lifecycleState: 'PUBLISHED',
      distribution: {
        feedDistribution: 'MAIN_FEED',
        targetEntities: [],
        thirdPartyDistributionChannels: [],
      },
    });
  });

  it('keeps article metadata optional and honors the chosen audience', async () => {
    reply(created(), new Response(null, { status: 201 }));
    const metadata = { title: 'News', description: 'Quarterly' };
    expect(
      await call('/share/article', { text, url, visibility: 'CONNECTIONS', ...metadata }),
    ).toEqual({ postId });
    expect(jsonBody(0)).toMatchObject({
      visibility: 'CONNECTIONS',
      content: { article: { source: url, ...metadata } },
    });
    expect(await call('/share/article', { text, url })).toEqual({});
    expect(jsonBody(1).content.article).toEqual({ source: url });
    expect(jsonBody(1).visibility).toBe('PUBLIC');
  });

  it('downloads an image without credentials and uploads the original bytes before sharing', async () => {
    reply(init(), download(), new Response(null, { status: 201 }), created());
    const data = {
      text,
      imageUrl,
      visibility: 'CONNECTIONS',
      title: 'Chart',
      description: 'Trend',
    };
    expect(await call('/share/image', data)).toEqual({ postId });
    expect(http.mock.calls.map(([endpoint]) => endpoint)).toEqual([
      'https://api.linkedin.com/rest/images?action=initializeUpload',
      imageUrl,
      uploadUrl,
      posts,
    ]);
    expect(jsonBody(0)).toEqual({ initializeUploadRequest: { owner: personUrn } });
    expect(http.mock.calls[1][1]?.headers).toBeUndefined();
    const put = http.mock.calls[2][1];
    expect(put).toMatchObject({
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream', Authorization: 'Bearer test-access' },
    });
    expect(new Uint8Array(put!.body as ArrayBuffer)).toEqual(bytes);
    expect(jsonBody(3)).toMatchObject({
      visibility: 'CONNECTIONS',
      content: { media: { id: image, title: 'Chart', altText: 'Trend' } },
    });
  });

  it.each([
    [0, 502, 'LINKEDIN_IMAGE_INIT_ERROR'],
    [1, 400, 'LINKEDIN_IMAGE_DOWNLOAD_ERROR'],
    [2, 502, 'LINKEDIN_IMAGE_UPLOAD_ERROR'],
  ] as const)('stops at image step %i on failure', async (step, status, code) => {
    if (step > 0) reply(init());
    if (step > 1) reply(download());
    reply(failure());
    expect((await call('/share/image', { text, imageUrl }, status)).code).toBe(code);
    expect(http).toHaveBeenCalledTimes(step + 1);
  });

  it.each([
    ['names', () => call('/share/image', { text, imageUrl: inner }, 400)],
    [
      'redirects to',
      () => {
        reply(new Response(null, { status: 302, headers: { location: inner } }));
        return call('/share/image', { text, imageUrl }, 400);
      },
    ],
  ])(
    'asks for no picture at an address of our own network that the person %s',
    async (_how, post) => {
      reply(init());
      expect((await post()).code).toBe('LINKEDIN_IMAGE_DOWNLOAD_ERROR');
      expect(http.mock.calls.map(([endpoint]) => endpoint)).not.toContain(inner);
    },
  );

  it.each([
    ['text', { text, visibility: 'CONNECTIONS' }],
    ['article', { text, url }],
    ['image', { text, imageUrl }],
  ] as const)('maps a rejected %s post to 502', async (kind, body) => {
    if (kind === 'image') reply(init(), download(), new Response());
    reply(failure());
    expect(await call('/share/' + kind, body, 502)).toEqual({
      success: false,
      error: 'LinkedIn API error (403): Rejected',
    });
    expect(http.mock.calls.at(-1)?.[0]).toBe(posts);
  });
});
