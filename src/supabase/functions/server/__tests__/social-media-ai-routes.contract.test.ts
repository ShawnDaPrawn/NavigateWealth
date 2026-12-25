// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request, type RequestOptions } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import app from '../social/social-media-ai-routes.ts';
import {
  deleteCustomTemplate,
  generateImage,
  generatePostText,
  updateCustomTemplate,
  type GenerateImageInput,
  type GeneratePostTextInput,
} from '../social/social-media-ai-service.ts';
import {
  AI_IMAGES_BUCKET,
  buildBrandedImagePrompt,
  callDALLE,
  dalleSizeForPlatform,
} from '../social/social-media-ai-images.ts';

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
const temp = 'https://images.example.org/temp.png';
const signedUrl = 'https://images.example.org/private.png';
const png = new Uint8Array([137, 80, 78, 71]);
const send = vi.fn();
const env = vi.fn();
const failed = { error: { message: 'Unavailable' } };
const providerBody = (index = 0) => JSON.parse(send.mock.calls[index][1].body);

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  vi.stubGlobal('Deno', {
    env: {
      get: env.mockImplementation((name) => (name === 'OPENAI_API_KEY' ? 'test' : undefined)),
    },
  });
  vi.stubGlobal(
    'fetch',
    send.mockImplementation(async (url: string) => {
      if (url.endsWith('/responses')) return Response.json({ output_text: output });
      if (url.endsWith('/images/generations'))
        return Response.json({ data: [{ url: temp, revised_prompt: 'Revised scene' }] });
      if (url === temp) return new Response(png);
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
    await expect(callDALLE('scene', '1024x1024')).rejects.toThrow(/not configured/);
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
    send.mockResolvedValueOnce(
      Response.json({
        output: [{ type: 'message', content: [{ text: fenced }] }],
        usage: { total_tokens: 84 },
      }),
    );
    const result = await post('/generate-post', {
      ...text,
      platforms: ['x', 'linkedin'],
      keyPoints: ['Tax year'],
      articleTitle: 'Budget',
      articleContent: 'b'.repeat(3000) + 'overflow',
      additionalInstructions: 'Explain terms',
    });
    expect(providerBody().input).toContain('b'.repeat(3000) + '...[truncated]');
    for (const phrase of ['Tax year', 'Title: Budget', 'Explain terms', 'max 280 chars'])
      expect(providerBody().input).toContain(phrase);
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

  it('retries with the inline compliance instructions and delivers copy even when history is unavailable', async () => {
    send
      .mockResolvedValueOnce(new Response('failed', { status: 503 }))
      .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: output } }] }));
    vi.mocked(kv.set).mockRejectedValueOnce(new Error('offline'));
    const result = await post('/generate-post', {
      ...text,
      articleContent: 'Short',
      includeHashtags: false,
      includeCTA: false,
    });
    expect(send.mock.calls[1][0]).toMatch(/chat\/completions$/);
    const [system, user] = providerBody(1).messages;
    expect(system.content).toContain('Never guarantee investment returns');
    expect(user.content).toContain('Include hashtags: No\nInclude CTA: No');
    expect(result).toMatchObject({
      tokensUsed: 0,
      posts: [{ content: 'Build an emergency fund.' }],
    });
    expect(kvStore.size).toBe(0);
  });

  it.each([
    [429, /rate limit/],
    [401, /authentication failed/],
    [503, /503 - Unavailable/],
  ] as const)(
    'surfaces chat failures (%s) without saving a generation',
    async (status, message) => {
      send
        .mockResolvedValueOnce(Response.json(failed, { status: 404 }))
        .mockResolvedValueOnce(Response.json(failed, { status }));
      await expect(generatePostText(text, 'author')).rejects.toThrow(message);
      expect(kvStore.size).toBe(0);
    },
  );
  it.each([
    ['invalid', /invalid response/],
    ['{}', /missing posts/],
    ['{"posts":{}}', /missing posts/],
  ] as const)('rejects malformed provider output %s', async (output_text, message) => {
    send.mockResolvedValueOnce(Response.json({ output_text }));
    await expect(generatePostText(text, 'author')).rejects.toThrow(message);
    expect(kvStore.size).toBe(0);
  });
});

describe('Private social images', () => {
  it('applies the stored palette and story dimensions, stores PNG bytes privately and renews access', async () => {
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
    expect(providerBody()).toMatchObject({ size: '1024x1792', quality: 'hd' });
    for (const phrase of ['Green (primary): #123456', 'Mountain trail', 'Saving', 'Muted sky'])
      expect(providerBody().prompt).toContain(phrase);
    const [asset] = result.images;
    expect(asset).toMatchObject({
      signedUrl,
      dimensions: '1024x1792',
      revisedPrompt: 'Revised scene',
    });
    const { storagePath } = asset;
    expect(storagePath).toContain('author/' + result.generationId + '_instagram_story_');
    expect(io.upload).toHaveBeenCalledWith(storagePath, png, {
      contentType: 'image/png',
      upsert: true,
    });
    expect(io.createSignedUrl).toHaveBeenCalledWith(storagePath, 3600);
    expect(await call('/image-history')).toMatchObject([{ result, createdBy: 'author' }]);
    io.createSignedUrl
      .mockResolvedValueOnce({ data: { signedUrl: 'renewed' } })
      .mockResolvedValueOnce(failed);
    expect(await post('/refresh-image-url', { storagePath })).toEqual({ signedUrl: 'renewed' });
    await post('/refresh-image-url', { storagePath }, 404);
  });
  it('uses the default landscape prompt if settings cannot be read', async () => {
    vi.mocked(kv.get).mockRejectedValueOnce(new Error('offline'));
    const prompt = await buildBrandedImagePrompt({ ...image, platform: 'linkedin' });
    expect(prompt).toContain('COLOUR PALETTE: Primary: deep navy blue');
    expect(prompt).toContain('LinkedIn landscape');
    expect(dalleSizeForPlatform('linkedin')).toBe('1792x1024');
    expect(dalleSizeForPlatform('unknown')).toBe('1792x1024');
  });

  it.each([
    [400, 'content policy', /safety system/],
    [400, 'bad size', /failed: bad size/],
    [429, 'busy', /rate limit/],
    [503, 'offline', /503 - offline/],
  ] as const)('reports image generation failures (%s %s)', async (status, message, expected) => {
    send.mockResolvedValueOnce(Response.json({ error: { message } }, { status }));
    await expect(callDALLE('scene', '1024x1024')).rejects.toThrow(expected);
    expect(io.upload).not.toHaveBeenCalled();
  });
  it('never records an image when download, storage or signing fails', async () => {
    const run = () => generateImage(image, 'author');
    send.mockResolvedValueOnce(Response.json({ data: [] }));
    await expect(run()).rejects.toThrow(/no image data/);
    send
      .mockResolvedValueOnce(Response.json({ data: [{ url: temp }] }))
      .mockResolvedValueOnce(new Response(null, { status: 410 }));
    await expect(run()).rejects.toThrow(/download generated image: 410/);
    expect(io.upload).not.toHaveBeenCalled();
    io.upload.mockResolvedValueOnce(failed);
    await expect(run()).rejects.toThrow(/Storage upload failed/);
    expect(io.createSignedUrl).not.toHaveBeenCalled();
    io.createSignedUrl.mockResolvedValueOnce({ data: null });
    await expect(run()).rejects.toThrow(/create signed URL/);
    expect(kvStore.size).toBe(0);
  });
});

describe('Personal workspace and activity', () => {
  it('saves linked copy and image results with each successful bundle', async () => {
    const bundle = await post('/generate-bundle', { text, image });
    expect(bundle.text.posts).toMatchObject([{ platform: 'x' }]);
    expect(bundle.image.images).toMatchObject([{ dimensions: '1024x1024', signedUrl }]);
    expect(kvStore.get('social_ai_bundle:' + bundle.bundleId)).toMatchObject({
      createdBy: 'author',
      result: bundle,
    });
    expect(await call('/history')).toMatchObject([{ result: bundle.text }]);
    expect(await call('/image-history')).toMatchObject([{ result: bundle.image }]);
    expect(io.createBucket).not.toHaveBeenCalled();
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
