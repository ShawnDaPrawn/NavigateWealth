import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BASE_URL, del, get, post, put, type APIResponse } from '../apiBase';
import { linkedinApi as linked } from '../linkedinApi';
import { socialMediaAIApi as ai } from '../socialMediaAIApi';
import { channelAssetsApi as assets } from '../channelAssetsApi';
import type { GeneratePostTextInput } from '../../types';

const session = vi.hoisted(() => vi.fn());
const client = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('@/utils/api', () => ({ api: client }));
vi.mock('@/utils/logger', () => ({ logger: { error: vi.fn() } }));
vi.mock('@/utils/supabase/info', () => ({ projectId: 'mock', publicAnonKey: 'anon' }));
vi.mock('@/utils/supabase/client', () => ({
  createClient: () => ({ auth: { getSession: session } }),
}));

const network = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', network);
  session.mockResolvedValue({ data: { session: { access_token: 'sample' } } });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const text: GeneratePostTextInput = {
  platforms: ['linkedin'],
  topic: 'Saving',
  tone: 'friendly',
  goal: 'education',
  includeCTA: true,
  includeHashtags: false,
};
const image = { platform: 'linkedin', subject: 'Budget', style: 'abstract' } as const;
const bundle = { text, image };
const template = {
  ...text,
  name: 'Savings',
  description: 'Guide',
  icon: 'book',
  color: 'navy',
  bgColor: 'white',
  topicPrompt: 'Budgeting',
  additionalInstructions: '',
};
const patch = { name: 'New title' };
const redirectUri = 'https://example.test/callback?tab=one&x=2';
const authPath = '/linkedin/auth-url?redirectUri=' + encodeURIComponent(redirectUri);
const complete = () => linked.handleCallback('code', 'state', redirectUri);
const callback = { code: 'code', state: 'state', redirectUri };
const message = { text: 'Hello', visibility: 'PUBLIC' };
const article = { text: 'Read', url: 'https://example.test/news', visibility: 'PUBLIC' };
const photo = { text: 'See', imageUrl: 'https://example.test/photo.png', visibility: 'PUBLIC' };
type Route = [string, string, () => Promise<APIResponse<unknown>>, unknown?];

it.each<Route>([
  ['GET', authPath, () => linked.getAuthUrl(redirectUri)],
  ['POST', '/linkedin/callback', complete, callback],
  ['GET', '/linkedin/status', linked.getStatus],
  ['POST', '/linkedin/disconnect', linked.disconnect],
  ['POST', '/linkedin/share/text', () => linked.shareText('Hello'), message],
  ['POST', '/linkedin/share/article', () => linked.shareArticle('Read', article.url), article],
  ['POST', '/linkedin/share/image', () => linked.shareImage('See', photo.imageUrl), photo],
  ['POST', '/social-media-ai/generate-post', () => ai.generatePostText(text), text],
  ['POST', '/social-media-ai/generate-image', () => ai.generateImage(image), image],
  ['POST', '/social-media-ai/generate-bundle', () => ai.generateBundle(bundle), bundle],
  ['GET', '/social-media-ai/history?limit=20', ai.getHistory],
  ['GET', '/social-media-ai/image-history?limit=20', ai.getImageHistory],
  ['GET', '/social-media-ai/generation/g', () => ai.getGeneration('g')],
  ['GET', '/social-media-ai/image-generation/i', () => ai.getImageGeneration('i')],
  ['GET', '/social-media-ai/status', ai.getStatus],
  ['GET', '/social-media-ai/analytics', ai.getAIAnalyticsSummary],
  ['GET', '/social-media-ai/templates', ai.getAllCustomTemplates],
  ['GET', '/social-media-ai/templates/t', () => ai.getCustomTemplate('t')],
  ['POST', '/social-media-ai/templates', () => ai.createCustomTemplate(template), template],
  ['PUT', '/social-media-ai/templates/t', () => ai.updateCustomTemplate('t', patch), patch],
  ['DELETE', '/social-media-ai/templates/t', () => ai.deleteCustomTemplate('t')],
])(
  '%s %s sends the authenticated request once and reports network failures',
  async (method, path, request, body) => {
    const data = { id: 'sample' };
    network.mockResolvedValueOnce(Response.json({ data }));
    expect(await request()).toEqual({ success: true, data });
    const headers = { Authorization: 'Bearer sample', 'Content-Type': 'application/json' };
    expect(network).toHaveBeenCalledExactlyOnceWith(BASE_URL + path, {
      method,
      headers,
      body: JSON.stringify(body),
    });
    network.mockRejectedValueOnce(new Error('Offline'));
    expect(await request()).toEqual({ success: false, error: 'Offline' });
    expect(network).toHaveBeenCalledTimes(2);
    network.mockRejectedValueOnce(new Error(''));
    expect(await request()).toMatchObject({ success: false, error: expect.stringMatching(/\S/) });
  },
);

it.each([
  ['GET', get],
  ['POST', post],
  ['PUT', put],
  ['DELETE', del],
] as const)('handles unavailable sessions and non-JSON failures on %s', async (method, send) => {
  session
    .mockRejectedValueOnce(new Error('Session unavailable'))
    .mockResolvedValue({ data: { session: null } });
  network
    .mockResolvedValueOnce(Response.json({ ok: true }))
    .mockResolvedValueOnce(new Response('Offline', { status: 503, statusText: 'Unavailable' }))
    .mockRejectedValueOnce(new Error(''));
  expect(await send('/test')).toEqual({ success: true, data: { ok: true } });
  expect(network.mock.calls[0][1]).toMatchObject({
    method,
    headers: { Authorization: 'Bearer anon' },
  });
  expect(await send('/test')).toEqual({ success: false, error: 'HTTP 503: Unavailable' });
  expect(network.mock.calls[1][1]?.headers).toMatchObject({ Authorization: 'Bearer anon' });
  expect(await send('/test')).toEqual({ success: false, error: 'Network error' });
});

it.each([post, put])('serializes changes and preserves the server rejection', async (send) => {
  network.mockResolvedValue(Response.json({ error: 'Restricted' }, { status: 403 }));
  expect(await send('/test', patch)).toEqual({ success: false, error: 'Restricted' });
  expect(network.mock.calls[0][1]?.body).toBe(JSON.stringify(patch));
});

it('pages channel media and treats missing lists as empty', async () => {
  client.get.mockResolvedValue({}).mockResolvedValueOnce({ data: [{ channel: 'x' }] });
  expect(await assets.listChannels()).toEqual([{ channel: 'x' }]);
  expect(await assets.listChannels()).toEqual([]);
  expect(await assets.list()).toEqual([]);
  expect(client.get).toHaveBeenLastCalledWith('/social-library/assets?limit=60&offset=0');
  client.get.mockResolvedValue({ data: [{ id: 'media' }] });
  const filters = {
    channel: 'x',
    status: 'available',
    mediaType: 'video',
    limit: 5,
    offset: 10,
  } as const;
  expect(await assets.list(filters)).toEqual([{ id: 'media' }]);
  expect(client.get).toHaveBeenLastCalledWith(
    '/social-library/assets?channel=x&status=available&mediaType=video&limit=5&offset=10',
  );
});

it('uploads the original file without automatic retries and tracks how it was used', async () => {
  const file = new File(['sample'], 'sample.png', { type: 'image/png' });
  const data = { id: 'media' };
  const base = '/social-library/assets';
  client.post.mockResolvedValue({ data });
  expect(await assets.upload('linkedin', file)).toEqual(data);
  const form: FormData = client.post.mock.calls[0][1];
  expect(client.post).toHaveBeenCalledWith(base, expect.any(FormData), {
    retryTransientFailures: false,
  });
  expect(Object.fromEntries(form)).toEqual({ file, channel: 'linkedin', fileName: file.name });
  await assets.markUsed('media', 'buffer-post');
  expect(client.post).toHaveBeenLastCalledWith(base + '/media/used', {
    bufferPostId: 'buffer-post',
  });
  await assets.markUsed('media');
  expect(client.post).toHaveBeenLastCalledWith(base + '/media/used', {});
  const edit = { altText: 'A chart' };
  client.patch.mockResolvedValue({ data: edit });
  expect(await assets.update('media', edit)).toEqual(edit);
  expect(client.patch).toHaveBeenCalledWith(base + '/media', edit);
  await assets.remove('media');
  expect(client.delete).toHaveBeenCalledWith(base + '/media');
});
