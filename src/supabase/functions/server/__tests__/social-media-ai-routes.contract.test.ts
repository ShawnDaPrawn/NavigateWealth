// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request, type RequestOptions } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import { bytesToBase64 } from '../base64.ts';
import app from '../social/social-media-ai-routes.ts';
import {
  deleteCustomTemplate,
  generateImage,
  generatePostText,
  updateCustomTemplate,
  type GenerateImageInput,
  type GeneratePostTextInput,
} from '../social/social-media-ai-service.ts';
import { AI_IMAGES_BUCKET, buildBrandedImagePrompt } from '../social/social-media-ai-images.ts';
import { drawImage } from '../social/social-image-client.ts';
import { socialImageSize } from '../../../../shared/social/imageFormats.ts';
import { resetAvailableModelsCache } from '../ai-model-config.ts';

vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(
    ['admin'],
    'FORBIDDEN',
  ),
}));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../quality-issues-runtime-server.ts', () => ({ scheduleRuntimeServerIssue: vi.fn() }));
const io = vi.hoisted(() => ({
  check: vi.fn(),
  listBuckets: vi.fn(),
  createBucket: vi.fn(),
  upload: vi.fn(),
  createSignedUrl: vi.fn(),
  createSignedUrls: vi.fn(),
  download: vi.fn(),
}));
vi.mock('../rateLimiter.ts', () => ({ checkRateLimit: io.check }));
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    storage: { listBuckets: io.listBuckets, createBucket: io.createBucket, from: () => io },
  }),
}));

const text: GeneratePostTextInput = {
  platforms: ['x'],
  topic: 'Saving for retirement',
  tone: 'friendly',
  goal: 'education',
  includeHashtags: true,
  includeCTA: true,
};
const image: GenerateImageInput = {
  platform: 'instagram',
  subject: 'Mountain trail',
  style: 'abstract',
};
const output = JSON.stringify({ posts: [{ platform: 'x', content: 'Build an emergency fund.' }] });
const signedUrl = 'https://images.example.org/private.png';
const png = new Uint8Array([137, 80, 78, 71]);
const written = (content: string, usage?: unknown) =>
  Response.json({ output_text: content, usage });
const drawn = () => Response.json({ data: [{ b64_json: bytesToBase64(png) }] });
const send = vi.fn();
const env = vi.fn();
const failed = { error: { message: 'Unavailable' } };
/** The requests that asked for something, without the look at which models there are. */
const asked = () => send.mock.calls.filter(([url]) => !String(url).endsWith('/v1/models'));
const providerBody = (index = 0) => JSON.parse(asked()[index][1].body);
/** Answer the next request with `path` in it; the ones after it are answered as usual. */
const answerOnce = (path: string, ...answers: Response[]) => {
  const usual = send.getMockImplementation()!;
  send.mockImplementation(async (url: string, init?: unknown) =>
    url.includes(path) && answers.length > 0 ? answers.shift()! : usual(url, init),
  );
};

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  resetAvailableModelsCache();
  vi.stubGlobal('Deno', {
    env: {
      get: env.mockImplementation((name) => (name === 'OPENAI_API_KEY' ? 'test' : undefined)),
    },
  });
  vi.stubGlobal(
    'fetch',
    send.mockImplementation(async (url: string) => {
      if (url.endsWith('/v1/models')) {
        return Response.json({ data: [{ id: 'gpt-6.1-sol' }, { id: 'gpt-image-2' }] });
      }
      if (url.endsWith('/responses')) return written(output);
      if (url.includes('/images/')) return drawn();
      throw new Error('Unexpected request: ' + url);
    }),
  );
  io.check.mockResolvedValue({
    allowed: true,
    remaining: 10,
    resetAt: new Date(Date.now() + 60000),
  });
  io.listBuckets.mockResolvedValue({ data: [{ name: AI_IMAGES_BUCKET }] });
  io.createBucket.mockResolvedValue({ error: null });
  io.upload.mockResolvedValue({ error: null });
  io.createSignedUrl.mockResolvedValue({ data: { signedUrl } });
  io.createSignedUrls.mockImplementation(async (paths: string[]) => ({
    data: paths.map((path) => ({ path, signedUrl: 'fresh:' + path })),
  }));
  io.download.mockResolvedValue({ data: new Blob([png], { type: 'image/jpeg' }) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function call(path: string, opts: RequestOptions = {}, status = 200) {
  const res = await request(app, path, { user: 'author', ...opts });
  const body = await res.json();
  expect(res.status, path + ' ' + JSON.stringify(body)).toBe(status);
  if (status === 200) expect(body.success).toBe(true);
  return body.data ?? body;
}
const post = (path: string, body: unknown, status = 200) =>
  call(path, { method: 'POST', body }, status);

describe('Social media AI access and validation', () => {
  it('keeps the public probe independent of access to content and configuration', async () => {
    const health = await request(app, '/', { auth: false });
    expect(await health.json()).toEqual({ service: 'social-media-ai', status: 'active' });
    for (const [method, paths] of Object.entries({
      GET: ['/status', '/history', '/image-history', '/generation/a', '/analytics', '/templates'],
      POST: [
        '/generate-post',
        '/generate-bundle',
        '/generate-image',
        '/refresh-image-url',
        '/templates',
      ],
      PUT: ['/templates/a'],
      DELETE: ['/templates/a'],
    })) {
      for (const path of paths) {
        await call(path, { method, auth: false }, 401);
        await call(path, { method, as: 'client' }, 403);
      }
    }
    expect(io.check).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
  it('reports key availability without sending content when no key is configured', async () => {
    expect(await call('/status')).toEqual({ configured: true });
    env.mockReturnValue(undefined);
    expect(await call('/status')).toEqual({ configured: false });
    await expect(generatePostText(text, 'author')).rejects.toThrow(/not configured/);
    await expect(drawImage('scene', '1088x1360')).rejects.toThrow(/not configured/);
    expect(send).not.toHaveBeenCalled();
  });

  it('enforces an account budget on every generation action before contacting a provider', async () => {
    io.check.mockImplementation(async (id: string) => ({
      allowed: id !== 'usr:author',
      remaining: 0,
      resetAt: new Date(Date.now() + 30000),
    }));
    for (const path of ['/generate-post', '/generate-image', '/generate-bundle']) {
      expect((await post(path, {}, 429)).code).toBe('AI_USAGE_LIMIT');
    }
    expect(io.check).toHaveBeenCalledWith(
      'usr:author',
      'ai_burst:social-media-ai',
      expect.any(Object),
    );
    expect(send).not.toHaveBeenCalled();
  });

  it('rejects invalid media, templates and empty signing paths before writing', async () => {
    await post('/generate-post', { ...text, platforms: [] }, 400);
    await post('/generate-image', { ...image, subject: 'hi' }, 400);
    await post('/generate-bundle', { image, text: { ...text, tone: 'unknown' } }, 400);
    await post('/templates', { name: 'a' }, 400);
    await call('/templates/a', { method: 'PUT', body: { platforms: [] } }, 400);
    await post('/refresh-image-url', { storagePath: '' }, 400);
    expect(io.createSignedUrl).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(kvStore.size).toBe(0);
  });
});

describe('Generated copy', () => {
  it('bounds article input, normalizes tags and includes them in each platform limit', async () => {
    const posts = [
      {
        platform: 'x',
        content: 'a'.repeat(270),
        hashtags: ['#tax', 'save'],
        callToAction: 'Learn more',
      },
      { platform: 'linkedin', content: 'b'.repeat(3000) },
    ];
    const fenced = '```json\n' + JSON.stringify({ posts }) + '\n```';
    answerOnce('/responses', written(fenced, { total_tokens: 84 }), written(fenced));
    const result = await post('/generate-post', {
      ...text,
      platforms: ['x', 'linkedin'],
      keyPoints: ['Tax year'],
      articleTitle: 'Budget',
      articleContent: 'b'.repeat(3000) + 'overflow',
      additionalInstructions: 'Explain terms',
    });
    const { input, model, store, text: answer } = providerBody();
    expect({ model, store }).toEqual({ model: 'gpt-6.1-sol', store: false });
    expect(answer.format).toMatchObject({ type: 'json_schema', strict: true });
    const [system, user] = input.map((message: { content: unknown }) =>
      JSON.stringify(message.content),
    );
    expect(system).toContain('Never guarantee investment returns');
    expect(user).toContain('b'.repeat(3000) + '...[truncated]');
    for (const phrase of ['Tax year', 'Title: Budget', 'Explain terms', 'max 280 chars'])
      expect(user).toContain(phrase);
    expect(result).toMatchObject({
      tokensUsed: 84,
      posts: [
        {
          hashtags: ['tax', 'save'],
          characterCount: 282,
          characterLimit: 280,
          withinLimit: false,
          callToAction: 'Learn more',
        },
        { hashtags: [], characterCount: 3000, withinLimit: true },
      ],
    });
    expect(await call('/generation/' + result.generationId)).toMatchObject({
      createdBy: 'author',
      result,
    });
    await call('/generation/missing', {}, 404);
  });

  it('delivers copy even when history is unavailable', async () => {
    vi.mocked(kv.set).mockRejectedValueOnce(new Error('offline'));
    const result = await post('/generate-post', {
      ...text,
      articleContent: 'Short',
      includeHashtags: false,
      includeCTA: false,
    });
    expect(asked()).toHaveLength(1);
    expect(JSON.stringify(providerBody().input[1].content)).toContain(
      'Include hashtags: No\\nInclude CTA: No',
    );
    expect(result).toMatchObject({
      tokensUsed: 0,
      posts: [{ content: 'Build an emergency fund.' }],
    });
    expect(kvStore.size).toBe(0);
  });

  it('asks once more for a post that is too long, and keeps the shorter one', async () => {
    const x = (content: string) => JSON.stringify({ posts: [{ platform: 'x', content }] });
    answerOnce(
      '/responses',
      written(x('a'.repeat(300)), { total_tokens: 10 }),
      written(x('Short enough.'), { total_tokens: 5 }),
    );
    const result = await post('/generate-post', text);
    expect(asked()).toHaveLength(2);
    expect(JSON.stringify(providerBody(1).input)).toContain('at most 238 characters');
    expect(result).toMatchObject({
      tokensUsed: 15,
      posts: [{ content: 'Short enough.', withinLimit: true }],
    });
  });

  it('returns only the platforms asked for, one post each, in that order', async () => {
    const posts = ['facebook', 'x', 'x', 'linkedin'].map((platform, n) => ({
      platform,
      content: 'Post ' + n,
    }));
    answerOnce('/responses', written(JSON.stringify({ posts })));
    const result = await post('/generate-post', { ...text, platforms: ['linkedin', 'x'] });
    expect(result.posts).toMatchObject([
      { platform: 'linkedin', content: 'Post 3' },
      { platform: 'x', content: 'Post 1' },
    ]);
  });

  it.each([
    [429, 429, /rate limit/],
    [503, 502, /could not write/],
  ] as const)(
    'tells the person what a provider failure (%s) means, and saves nothing',
    async (status, answered, message) => {
      const refuse = () => Response.json(failed, { status });
      answerOnce('/responses', refuse());
      answerOnce('/chat/completions', refuse());
      const body = await post('/generate-post', text, answered);
      expect(body.error).toMatch(message);
      expect(kvStore.size).toBe(0);
    },
  );
  it.each([
    ['invalid', /could not be read/],
    ['{}', /no posts/],
    ['{"posts":{}}', /no posts/],
    [JSON.stringify({ posts: [{ platform: 'facebook', content: 'Hi' }] }), /no posts/],
  ] as const)('rejects malformed provider output %s', async (answer, message) => {
    answerOnce('/responses', written(answer));
    await expect(generatePostText(text, 'author')).rejects.toThrow(message);
    expect(kvStore.size).toBe(0);
  });
});

describe('Private social images', () => {
  it('applies the stored palette and story dimensions, stores the bytes privately and renews access', async () => {
    kvStore.set('brand:colours:palette', {
      swatches: [{ name: 'Green', group: 'primary', hex: '#123456' }],
    });
    kvStore.set('brand:guidelines:voice', { tone: 'Warm', notes: 'Simple', terminology: 'Plans' });
    io.listBuckets.mockResolvedValueOnce({ data: [] });
    const result = await post('/generate-image', {
      ...image,
      platform: 'instagram_story',
      topic: 'Saving',
      quality: 'hd',
      additionalInstructions: 'Muted sky',
    });
    expect(io.createBucket).toHaveBeenCalledWith(AI_IMAGES_BUCKET, { public: false });
    // The service answers 400 to a parameter it does not know, so nothing else goes out.
    expect(providerBody()).toEqual({
      model: 'gpt-image-2',
      prompt: expect.any(String),
      n: 1,
      size: '1008x1792',
      quality: 'high',
      output_format: 'jpeg',
      output_compression: 92,
    });
    for (const phrase of ['Green (primary): #123456', 'Mountain trail', 'Saving', 'Muted sky'])
      expect(providerBody().prompt).toContain(phrase);
    const [asset] = result.images;
    expect(asset).toMatchObject({
      signedUrl,
      dimensions: '1008x1792',
      revisedPrompt: providerBody().prompt,
    });
    const { storagePath } = asset;
    expect(storagePath).toContain('author/' + result.generationId + '_instagram_story_');
    expect(io.upload).toHaveBeenCalledWith(storagePath, png, {
      contentType: 'image/jpeg',
      upsert: true,
    });
    expect(io.createSignedUrl).toHaveBeenCalledWith(storagePath, 3600);
    // The link in the record is an hour's; the history answers with one that works now.
    expect(await call('/image-history')).toMatchObject([
      {
        createdBy: 'author',
        result: { images: [{ storagePath, signedUrl: 'fresh:' + storagePath }] },
      },
    ]);
    io.createSignedUrl
      .mockResolvedValueOnce({ data: { signedUrl: 'renewed' } })
      .mockResolvedValueOnce(failed);
    expect(await post('/refresh-image-url', { storagePath })).toEqual({ signedUrl: 'renewed' });
    await post('/refresh-image-url', { storagePath }, 404);
  });
  it('uses the default landscape prompt if settings cannot be read', async () => {
    vi.mocked(kv.get).mockRejectedValueOnce(new Error('offline'));
    const prompt = await buildBrandedImagePrompt({ ...image, platform: 'linkedin' });
    expect(prompt).toContain('deep navy blue (#313653)');
    expect(prompt).toContain('LinkedIn landscape');
    expect(socialImageSize('linkedin')).toBe('1536x800');
    expect(socialImageSize('unknown')).toBe('1536x800');
  });

  it.each([
    [400, 'content policy', 422, /safety system/],
    [400, 'bad size', 502, /could not draw/],
    [401, 'bad key', 502, /API key/],
    [429, 'busy', 429, /rate limit/],
    [503, 'offline', 502, /could not draw/],
  ] as const)(
    'tells the person what an image failure means (%s %s)',
    async (status, message, answered, expected) => {
      answerOnce('/images/', Response.json({ error: { message } }, { status }));
      expect((await post('/generate-image', image, answered)).error).toMatch(expected);
      expect(io.upload).not.toHaveBeenCalled();
    },
  );
  it('goes to the next model when the first one is not there after all', async () => {
    answerOnce(
      '/v1/models',
      Response.json({ data: [{ id: 'gpt-image-2.5-sunburst' }, { id: 'gpt-image-2' }] }),
    );
    answerOnce('/images/', Response.json({ error: { code: 'model_not_found' } }, { status: 404 }));
    const result = await post('/generate-image', image);
    expect(asked().map((_, n) => providerBody(n).model)).toEqual([
      'gpt-image-2.5-sunburst',
      'gpt-image-2',
    ]);
    expect(result.images[0].model).toBe('gpt-image-2');
  });
  it('changes an earlier picture of the same person, and nobody else’s', async () => {
    const changeOf = { storagePath: 'author/a.jpg', instruction: 'Make it evening' };
    await post('/generate-image', { ...image, changeOf });
    const [[url, sent]] = asked();
    expect(url).toMatch(/images\/edits$/);
    expect(sent.headers).not.toHaveProperty('Content-Type');
    expect(sent.body.get('prompt')).toContain('Change only this: Make it evening');
    expect(io.download).toHaveBeenCalledWith('author/a.jpg');

    for (const storagePath of ['other/a.jpg', 'author/../other/a.jpg']) {
      await post('/generate-image', { ...image, changeOf: { ...changeOf, storagePath } }, 404);
    }
    expect(asked()).toHaveLength(1);
    io.download.mockResolvedValueOnce({ data: null, error: { message: 'gone' } });
    await post('/generate-image', { ...image, changeOf }, 404);
  });
  it('keeps a picture with words beside the drawn ones, and only a JPEG', async () => {
    const send = async (
      bytes: number[],
      platform = 'instagram',
      user: string | null = 'author',
    ) => {
      const body = new FormData();
      body.append('file', new Blob([new Uint8Array(bytes)]), 'picture.jpg');
      body.append('platform', platform);
      return app.request('/finished-image', {
        method: 'POST',
        headers: user ? { Authorization: 'Bearer t', 'x-test-user': user } : {},
        body,
      });
    };
    const kept = await send([0xff, 0xd8, 0xff, 0xe0]);
    expect(kept.status).toBe(200);
    const { data } = await kept.json();
    expect(data).toMatchObject({ signedUrl });
    expect(data.storagePath).toMatch(/^author\/.+_instagram_finished\.jpg$/);
    expect(kvStore.size).toBe(0);

    expect((await send([...png])).status).toBe(400);
    expect((await send([0xff, 0xd8, 0xff], 'myspace')).status).toBe(400);
    expect((await send([0xff, 0xd8, 0xff], 'x', null)).status).toBe(401);
    expect(io.upload).toHaveBeenCalledTimes(1);
  });
  it('never records an image when drawing, storage or signing fails', async () => {
    const run = () => generateImage(image, 'author');
    answerOnce('/images/', Response.json({ data: [] }));
    await expect(run()).rejects.toThrow(/returned no image/);
    expect(io.upload).not.toHaveBeenCalled();
    io.upload.mockResolvedValueOnce(failed);
    await expect(run()).rejects.toThrow(/could not be saved/);
    expect(io.createSignedUrl).not.toHaveBeenCalled();
    io.createSignedUrl.mockResolvedValueOnce({ data: null });
    await expect(run()).rejects.toThrow(/could not be opened/);
    expect(kvStore.size).toBe(0);
  });
});

describe('Personal workspace and activity', () => {
  it('saves linked copy and image results with each successful bundle', async () => {
    const bundle = await post('/generate-bundle', { text, image });
    expect(bundle.text.posts).toMatchObject([{ platform: 'x' }]);
    expect(bundle.image.images).toMatchObject([{ dimensions: '1088x1360', signedUrl }]);
    expect(kvStore.get('social_ai_bundle:' + bundle.bundleId)).toMatchObject({
      createdBy: 'author',
      result: bundle,
    });
    expect(await call('/history')).toMatchObject([{ result: bundle.text }]);
    expect(await call('/image-history')).toMatchObject([
      { result: { generationId: bundle.image.generationId } },
    ]);
    expect(io.createBucket).not.toHaveBeenCalled();
  });

  it('keeps the half of a bundle that worked', async () => {
    answerOnce(
      '/images/',
      Response.json({ error: { message: 'content policy' } }, { status: 400 }),
    );
    const noPicture = await post('/generate-bundle', { text, image });
    expect(noPicture).toMatchObject({ image: null, text: { posts: [{ platform: 'x' }] } });
    expect(noPicture.problem).toMatch(/text is ready.*safety system/);

    answerOnce('/responses', written('{}'));
    const noText = await post('/generate-bundle', { text, image });
    expect(noText).toMatchObject({ text: null, image: { images: [{ signedUrl }] } });
    expect(noText.problem).toMatch(/picture is ready.*no posts/);

    answerOnce('/images/', Response.json({}, { status: 503 }));
    answerOnce('/responses', written('{}'));
    await post('/generate-bundle', { text, image }, 502);
  });

  it('returns the finished bundle when history writes fail', async () => {
    const failure = new Error('History unavailable');
    vi.mocked(kv.set)
      .mockRejectedValueOnce(failure)
      .mockRejectedValueOnce(failure)
      .mockRejectedValueOnce(failure);
    const bundle = await post('/generate-bundle', { text, image });
    expect(bundle.text.posts[0].platform).toBe('x');
    expect(bundle.image.images[0].signedUrl).toEqual(signedUrl);
    expect(await call('/history')).toEqual([]);
    expect(await call('/image-history')).toEqual([]);
    expect(kvStore.size).toBe(0);
  });

  it('keeps templates private, preserves ownership on edits and handles removed templates', async () => {
    expect(await call('/templates')).toEqual([]);
    const template = await post('/templates', {
      ...text,
      name: 'Budget basics',
      description: 'A short tip',
      icon: 'message',
      color: 'navy',
      bgColor: 'white',
      additionalInstructions: 'Short',
    });
    const { id } = template;
    expect(template).toMatchObject({ createdBy: 'author', topicPrompt: '' });
    const path = '/templates/' + id;
    const edited = await call(path, {
      method: 'PUT',
      body: { name: 'Savings', createdBy: 'other' },
    });
    expect(edited).toMatchObject({ id, name: 'Savings', createdBy: 'author' });
    await expect(updateCustomTemplate(id, { name: 'Another' }, 'other')).rejects.toThrow(
      /only edit/,
    );
    await expect(deleteCustomTemplate(id, 'other')).rejects.toThrow(/only delete/);
    for (const opts of [{ method: 'PUT', body: { name: 'Mine' } }, { method: 'DELETE' }]) {
      await call(path, { ...opts, user: 'other' }, 403);
    }
    expect(await call('/templates', { user: 'other' })).toEqual([]);
    expect(await call('/templates')).toEqual([edited]);
    await call(path, { method: 'DELETE' });
    await call(path, { method: 'DELETE' }, 404);
    await call(path, { method: 'PUT', body: { name: 'Gone' } }, 404);
    expect(await call('/templates')).toEqual([]);
  });

  it('filters history before limiting and separates monthly activity from all-time totals', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-31T12:00:00Z'));
    for (const [kind, input] of Object.entries({
      generation: text,
      image,
      bundle: { text, image },
    })) {
      const save = (id: string, createdAt: string, createdBy = 'author') =>
        kvStore.set('social_ai_' + kind + ':' + id, { id, createdAt, createdBy, input });
      save('old', '2026-03-01T12:00:00Z');
      save('today', '2026-03-31T11:00:00Z');
      save('hidden', '2026-03-31T11:30:00Z', 'other');
    }
    for (const path of ['/history', '/image-history']) {
      expect(await call(path + '?limit=1')).toMatchObject([{ id: 'today' }]);
      expect(await call(path + '?limit=invalid')).toMatchObject([{ id: 'today' }, { id: 'old' }]);
    }
    const stats = await call('/analytics');
    expect(stats).toMatchObject({
      totalGenerations: 6,
      totalTextGenerations: 2,
      totalImageGenerations: 2,
      totalBundleGenerations: 2,
      platformBreakdown: { x: 4, instagram: 2 },
      styleBreakdown: { abstract: 4 },
      goalBreakdown: { education: 4 },
      toneBreakdown: { friendly: 4 },
    });
    expect(stats.dailyActivity).toHaveLength(30);
    expect(stats.dailyActivity.at(-1)).toEqual({
      date: '2026-03-31',
      text: 1,
      image: 1,
      bundle: 1,
    });
    expect(
      stats.dailyActivity
        .slice(0, -1)
        .every(
          (d: { text: number; image: number; bundle: number }) => d.text + d.image + d.bundle === 0,
        ),
    ).toBe(true);
    expect(stats.recentGenerations).toHaveLength(6);
    expect(stats.recentGenerations[0].id).toBe('today');
  });
});
