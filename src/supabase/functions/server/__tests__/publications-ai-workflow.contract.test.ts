import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { request } from './helpers/contract-harness.ts';
import app from '../publications-ai-routes.ts';
import { generateFullArticle, searchUnsplashImage } from '../publications-ai-service.ts';
import { deriveImageSearchQuery } from '../publications-ai-images.ts';
import { postProcess } from '../publications-ai-postprocess.ts';

const checkRateLimit = vi.hoisted(() => vi.fn());
vi.mock('../rateLimiter.ts', () => ({ checkRateLimit }));
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  return { requireAdmin: makeRoleGate(['admin'], 'ADMIN_REQUIRED') };
});

const http = vi.fn<typeof fetch>();
const env = new Map<string, string>();
const allowed = { allowed: true, remaining: 10, resetAt: new Date('2035-01-01') };
const content = 'Review your retirement goals.';
const brief = {
  topic: 'Tax & retirement!',
  audience: 'clients',
  tone: 'educational',
  targetLength: 'short',
} as const;
const raw = 'https://photo.example.test/sample?ix=1';
const photo = { id: 'fresh', urls: { raw }, user: { name: 'Example', links: { html: '/artist' } } };
const chat = (text: string) =>
  Response.json({ choices: [{ message: { content: text } }], usage: { total_tokens: 15 } });
const workflow = (article: unknown) => Response.json({ output_text: JSON.stringify(article) });
const sent = (index = 0) => JSON.parse(String(http.mock.calls[index][1]?.body));
const searchParams = (index: number) => new URL(String(http.mock.calls[index][0])).searchParams;
function error(status: number) {
  const response = new Response('provider detail', { status });
  if (status === 503) vi.spyOn(response, 'text').mockRejectedValue(new Error('Stream closed'));
  return response;
}
function reply(...responses: Response[]) {
  for (const response of responses) http.mockResolvedValueOnce(response);
}
function enablePhotos() {
  env.set('UNSPLASH_ACCESS_KEY', 'sample-photo-key');
}

beforeEach(() => {
  env.clear();
  env.set('OPENAI_API_KEY', 'test-editor');
  checkRateLimit.mockReset().mockResolvedValue(allowed);
  vi.stubGlobal('Deno', { env });
  vi.stubGlobal('fetch', http.mockReset());
});
afterEach(() => vi.unstubAllGlobals());

async function call(path: string, body?: unknown, status = 200) {
  const method = body === undefined ? 'GET' : 'POST';
  const res = await request(app, path, { method, body, user: 'editor' });
  expect(res.status, path).toBe(status);
  return res.json();
}
async function edit(action: string, output: string, extra = {}) {
  reply(chat(output));
  const result = await call('/generate', { action, content, ...extra });
  expect(result).toMatchObject({ success: true, data: { action, tokensUsed: 15 } });
  return result.data;
}

describe('publication generation access and limits', () => {
  it('authenticates before metering and stops generation at the editor quota', async () => {
    expect(await call('/')).toEqual({ service: 'publications-ai', status: 'active' });
    const path = '/generate-article';
    const options = { method: 'POST', body: brief };
    expect((await request(app, path, { ...options, auth: false })).status).toBe(401);
    expect((await request(app, path, { ...options, as: 'client' })).status).toBe(403);
    expect(checkRateLimit).not.toHaveBeenCalled();
    checkRateLimit
      .mockResolvedValueOnce(allowed)
      .mockResolvedValueOnce({ ...allowed, allowed: false, remaining: 0 });
    expect((await call(path, brief, 429)).code).toBe('AI_USAGE_LIMIT');
    expect(checkRateLimit.mock.lastCall?.slice(0, 2)).toEqual([
      'usr:editor',
      'ai_burst:publications-ai',
    ]);
    expect(http).not.toHaveBeenCalled();
  });

  it.each([
    ['Action is required', {}],
    ['Invalid action', { action: 'other' }],
    ['Content is required', { action: 'expand' }],
    ['maximum length', { action: 'tone', content: 'x'.repeat(50001) }],
  ] as const)('rejects editing input for %s', async (reason, body) => {
    expect((await call('/generate', body, 400)).error).toContain(reason);
    expect(http).not.toHaveBeenCalled();
  });

  it.each([
    ['Topic', { topic: 42 }],
    ['Topic is required', { topic: ' a ' }],
    ['maximum length', { topic: 'x'.repeat(501) }],
    ['Tone', { tone: 'wrong' }],
    ['Audience', { audience: 'wrong' }],
    ['Target length', { targetLength: 'wrong' }],
  ] as const)('validates %s before generation', async (reason, patch) => {
    const rejected = await call('/generate-article', { ...brief, ...patch }, 400);
    expect(rejected.error).toContain(reason);
    expect(http).not.toHaveBeenCalled();
  });

  it.each([
    ['/generate', { action: 'improve', content }],
    ['/generate-article', brief],
  ] as const)('handles provider errors on %s', async (path, body) => {
    env.delete('OPENAI_API_KEY');
    expect((await call(path, body, 503)).error).toContain('not configured');
    expect(http).not.toHaveBeenCalled();
    env.set('OPENAI_API_KEY', 'test-editor');
    http.mockImplementation(async () => error(429));
    const failure = await call(path, body, 500);
    expect(failure).toEqual({ success: false, error: 'OpenAI API error: 429' });
  });
});

describe('inline writing tools', () => {
  it.each([
    ['expand', 'Text to expand', 3000, 0.7],
    ['continue', 'Continue from', 3000, 0.7],
    ['summarize', 'Text to summarize', 2000, 0.7],
    ['improve', 'Text to improve', 2000, 0.7],
    ['fix_grammar', 'South African English', 2000, 0.3],
    ['tone', 'professional tone', 2000, 0.7],
  ] as const)('sets %s options', async (action, instruction, budget, temperature) => {
    const result = await edit(action, ' First paragraph\n\nSecond ');
    expect(result.result).toBe('<p>First paragraph</p>\n<p>Second</p>');
    expect(sent()).toMatchObject({ max_tokens: budget, temperature });
    expect(sent().messages[1].content).toContain(instruction);
    expect(sent().messages[1].content).toContain(content);
  });

  it('accepts a custom instruction without a selection and sends editorial context', async () => {
    const metadata = {
      articleTitle: 'Plan',
      articleExcerpt: 'Save',
      articleCategory: 'Tax',
      context: 'Goals',
    };
    const data = await edit('custom', '```html\n<p>Result</p>\n```', {
      ...metadata,
      prompt: 'Draft a lead',
      content: '',
    });
    expect(data.result).toBe('<p>Result</p>');
    for (const part of ['Draft a lead', ...Object.values(metadata)])
      expect(sent().messages[1].content).toContain(part);
  });

  it('normalizes headline options, strips excerpt HTML and truncates long text', async () => {
    const options = ['First', 'Second'];
    for (const output of [JSON.stringify(options), '1. "First"\n2. Second']) {
      const result = await edit('headline', output);
      expect(result).toMatchObject({ result: 'First', suggestions: options });
    }
    expect((await edit('excerpt', '<p>' + 'x'.repeat(300) + '</p>')).result).toBe('x'.repeat(250));
  });

  it('keeps severity and suggested fixes in compliance feedback', async () => {
    const issue = { text: 'Safe', severity: 'high', issue: 'Guarantee', suggestion: 'Add risks' };
    const answer = { summary: 'Revise', issues: [issue], overallRisk: 'high' };
    expect(await edit('compliance_check', JSON.stringify(answer))).toMatchObject({
      result: 'Revise',
      warnings: ['[HIGH] Guarantee: "Safe" — Add risks'],
      suggestions: ['Overall risk: high'],
    });
  });

  it('returns structured SEO improvements and the callout type separately from editor text', async () => {
    const seo = {
      metaDescription: 'Intro',
      seoTitle: 'Planning',
      readabilityScore: 'good',
      improvements: ['Shorten'],
      suggestedKeywords: ['goals'],
    };
    expect(await edit('seo_optimize', JSON.stringify(seo))).toMatchObject({
      result: 'Intro',
      suggestions: ['SEO Title: Planning', 'Readability: good', 'Shorten', 'Keyword: goals'],
    });
    const warning = JSON.stringify({ content: 'Check costs', type: 'warning' });
    expect(await edit('generate_callout', warning)).toMatchObject({
      result: 'Check costs',
      suggestions: ['warning'],
    });
  });

  const actions = ['headline', 'seo_optimize', 'generate_callout', 'compliance_check'] as const;
  it.each(actions)('retains plain text for an unstructured %s result', (action) => {
    const output = postProcess(action, 'Raw advice', 6);
    expect(output).toMatchObject({ result: 'Raw advice', action, tokensUsed: 6 });
  });
});

describe('article generation', () => {
  it('combines workflow text blocks, cleans fenced output and attaches the chosen photo', async () => {
    enablePhotos();
    const article = {
      title: 'Tax planning',
      excerpt: 'Save wisely',
      body: '<p>' + 'word '.repeat(201) + '</p>',
      suggestedSlug: 'plan',
      suggestedCategory: 'Planning',
      suggestedMetaDescription: 'Tax guide',
      imageSearchQuery: 'planning meeting',
    };
    const blocks = [
      { type: 'output_text', text: '```json\n' + JSON.stringify(article) },
      { type: 'image', text: 'ignore' },
      { type: 'text', text: '\n```' },
    ];
    const output = [{ type: 'reasoning' }, { type: 'message', content: blocks }];
    const response = Response.json({ output, usage: { total_tokens: 123 } });
    reply(response, Response.json({ results: [photo] }));
    const { data } = await call('/generate-article', {
      ...brief,
      availableCategories: ['Planning', 'Markets'],
      keyPoints: ['Fees', 'Growth'],
      additionalInstructions: 'Compare options',
      templateBody: '<h2>Costs</h2>',
    });
    const parts = ['1. Fees\n2. Growth', 'Planning, Markets', 'Compare options', '<h2>Costs</h2>'];
    for (const part of ['400-600 words', ...parts]) expect(sent().input).toContain(part);
    const { suggestedCategory, imageSearchQuery, ...expected } = article;
    expect(data).toMatchObject({
      ...expected,
      readingTimeMinutes: 2,
      suggestedCategoryName: suggestedCategory,
      tokensUsed: 123,
      unsplashPhotoId: 'fresh',
      suggestedHeroImageUrl: raw + '&w=1200&h=630&fit=crop&q=80',
      suggestedThumbnailUrl: raw + '&w=400&h=300&fit=crop&q=80',
    });
    expect(Object.fromEntries(searchParams(1))).toEqual({
      query: imageSearchQuery,
      per_page: '3',
      orientation: 'landscape',
      content_filter: 'high',
    });
  });

  it.each(['timeout', 'empty', 'unavailable'])('retries %s with chat', async (reason) => {
    if (reason === 'timeout') http.mockRejectedValueOnce(new Error('Timeout'));
    else reply(reason === 'empty' ? Response.json({ output: [] }) : error(503));
    reply(chat('Fallback one\n\nFallback two'));
    const { data } = await call('/generate-article', { ...brief, categoryName: 'Investing' });
    expect(sent().input).toContain('CATEGORY: Investing');
    expect(sent(1).messages[1].content).toBe(sent().input);
    expect(sent(1).max_tokens).toBe(4000);
    expect(data).toMatchObject({
      title: brief.topic,
      suggestedSlug: 'tax-retirement',
      readingTimeMinutes: 1,
      body: '<p>Fallback one</p>\n<p>Fallback two</p>',
      tokensUsed: 15,
    });
    expect(data).not.toHaveProperty('suggestedHeroImageUrl');
    expect(http).toHaveBeenCalledTimes(2);
  });

  it('handles incomplete article metadata, derives keywords and skips recently used images', async () => {
    enablePhotos();
    reply(workflow({ body: null }), Response.json({ results: [{ id: 'old' }, photo] }));
    const result = await generateFullArticle(brief, { excludeImageIds: new Set(['old']) });
    expect(result).toMatchObject({
      title: brief.topic,
      body: '',
      unsplashPhotoId: 'fresh',
      tokensUsed: 0,
    });
    expect(searchParams(1).get('query')).toBe('tax retirement');
    expect(searchParams(1).get('per_page')).toBe('10');
  });
});

describe('image selection', () => {
  beforeEach(enablePhotos);
  it('uses title keywords for long topics and a generic query when no terms remain', () => {
    const title = 'A guide to annual tax planning goals';
    expect(deriveImageSearchQuery(title, 'long '.repeat(20))).toBe('annual tax planning');
    expect(deriveImageSearchQuery('Title', 'The guide')).toBe('financial planning professional');
  });
  it('reports missing configuration separately from a configured search with no images', async () => {
    env.delete('UNSPLASH_ACCESS_KEY');
    expect((await call('/test-unsplash', undefined, 503)).configured).toBe(false);
    enablePhotos();
    reply(Response.json({}), Response.json({ results: [photo] }));
    const empty = await call('/test-unsplash');
    expect(empty).toMatchObject({
      success: false,
      configured: true,
      query: 'financial planning office',
    });
    expect(await call('/test-unsplash?q=savings')).toMatchObject({
      success: true,
      query: 'savings',
      data: { photographer: 'Example', photoId: 'fresh' },
    });
  });
  it('reuses the first image if all are excluded, falling back to full URL and unknown credit', async () => {
    http.mockResolvedValueOnce(Response.json({ results: [{ id: 'old', urls: { full: raw } }] }));
    expect(await searchUnsplashImage('budget', new Set(['old']))).toMatchObject({
      photoId: 'old',
      photographerName: 'Unknown',
      heroUrl: raw + '&w=1200&h=630&fit=crop&q=80',
    });
  });
  it.each([401, 403, 429, 503])('treats image provider HTTP %i as nonfatal', async (status) => {
    reply(error(status));
    expect(await searchUnsplashImage('budget')).toBeUndefined();
    expect(http).toHaveBeenCalledOnce();
  });
  it('skips placeholders, unusable photos and network failures', async () => {
    for (const key of ['bad', 'your-unsplash-access-key', 'sk-placeholder']) {
      env.set('UNSPLASH_ACCESS_KEY', key);
      expect(await searchUnsplashImage('budget')).toBeUndefined();
    }
    expect(http).not.toHaveBeenCalled();
    enablePhotos();
    http
      .mockResolvedValueOnce(Response.json({ results: [{ id: 'broken' }] }))
      .mockRejectedValueOnce(new Error('offline'));
    expect(await searchUnsplashImage('budget')).toBeUndefined();
    expect(await searchUnsplashImage('budget')).toBeUndefined();
  });
});
