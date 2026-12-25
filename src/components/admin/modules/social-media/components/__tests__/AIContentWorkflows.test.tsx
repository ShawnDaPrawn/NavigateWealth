import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AIContentGenerator } from '../AIContentGenerator';
import { AIArticleRepurposer } from '../AIArticleRepurposer';
import { AIGenerationHistory } from '../AIGenerationHistory';

const io = vi.hoisted(() => ({
  get: vi.fn(),
  ai: vi.fn(),
  text: vi.fn(),
  bundle: vi.fn(),
  copy: vi.fn(),
  compose: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: io }));
vi.mock('@/utils/api', () => ({ api: { get: io.get } }));
vi.mock('../../hooks/useSocialMediaAI', () => ({ useSocialMediaAI: io.ai }));

const post = {
  content: 'Plan ahead',
  platform: 'linkedin',
  hashtags: ['save', 'plan'],
  callToAction: 'Learn more',
  characterCount: 23,
  characterLimit: 3000,
  withinLimit: true,
};
const image = {
  signedUrl: '/preview.png',
  storagePath: 'drafts/a.png',
  platform: 'instagram',
  dimensions: '1024x1024',
};
const defaults = {
  isConfigured: true,
  generatePostText: io.text,
  generateBundle: io.bundle,
  history: [],
  imageHistory: [],
};
const article = {
  id: 'a',
  title: 'Budget basics',
  body: ' <p>Set a   <b>goal</b>.</p> ',
  published_at: '2026-01-02',
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const check = (name: string) => fireEvent.click(screen.getByRole('checkbox', { name }));
const fill = (placeholder: RegExp, value: string) =>
  fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });
const images = {
  input: { ...image, subject: 'Spring', style: 'abstract' },
  result: { images: [image] },
  id: 'scene',
  createdAt: '2024-03-04T00:00:00Z',
};

beforeAll(() => {
  if (!('scrollIntoView' in HTMLElement.prototype)) {
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      value: vi.fn(),
      configurable: true,
    });
    return () => {
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    };
  }
});
beforeEach(() => {
  vi.clearAllMocks();
  io.ai.mockReturnValue(defaults);
  io.get.mockResolvedValue({ data: [article] });
  io.text.mockResolvedValue({ success: true, data: { posts: [post] } });
  io.bundle.mockResolvedValue({
    success: true,
    data: { text: { posts: [post] }, image: { images: [image] } },
  });
  vi.stubGlobal(
    'navigator',
    Object.create(navigator, { clipboard: { value: { writeText: io.copy } } }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function select(index: number, name: RegExp) {
  fireEvent.keyDown(screen.getAllByRole('combobox')[index], { key: 'Enter' });
  fireEvent.keyDown(await screen.findByRole('option', { name }), { key: 'Enter' });
}
async function copy(expected: string) {
  vi.useFakeTimers();
  await act(async () => {
    click('Copy');
  });
  expect(io.copy).toHaveBeenCalledWith(expected);
  expect(button('Copied')).toBeTruthy();
  act(() => {
    vi.advanceTimersByTime(2000);
  });
  expect(button('Copy')).toBeTruthy();
  vi.useRealTimers();
}

describe('Social post drafts', () => {
  it('requires a topic and channel, then sends only the chosen settings and key points', async () => {
    render(<AIContentGenerator onUseContent={io.compose} />);
    expect(button('Generate Content').hasAttribute('disabled')).toBe(true);
    fill(/Benefits of tax/, '  Saving  ');
    click('LinkedIn');
    expect(button('Generate Content').hasAttribute('disabled')).toBe(true);
    click('Instagram');
    click('LinkedIn');
    await select(0, /Friendly/);
    await select(1, /Education/);
    check('Include hashtags');
    check('Include call-to-action');
    const point = screen.getByPlaceholderText(/Add a key point/);
    for (const value of ['  Emergency fund  ', 'Loans', 'Tax', 'Risk', 'Fees', 'Sixth']) {
      fireEvent.change(point, { target: { value } });
      fireEvent.keyDown(point, { key: 'Enter' });
    }
    expect(screen.getByText('5/5 key points')).toBeTruthy();
    expect(screen.queryByText('Sixth')).toBeNull();
    fireEvent.click(within(screen.getByText('Loans')).getByRole('button'));
    click('Show advanced options');
    fill(/Article title/, '  Tips ');
    fill(/Paste article/, '  Start early ');
    fill(/Any specific/, '  Be brief ');
    click('Generate Content');
    expect(await screen.findByText('Plan ahead')).toBeTruthy();
    expect(io.text).toHaveBeenCalledWith({
      platforms: ['instagram', 'linkedin'],
      topic: 'Saving',
      tone: 'friendly',
      goal: 'education',
      includeCTA: false,
      includeHashtags: false,
      keyPoints: ['Emergency fund', 'Tax', 'Risk', 'Fees'],
      articleTitle: 'Tips',
      articleContent: 'Start early',
      additionalInstructions: 'Be brief',
    });
    expect(screen.getByText('#save')).toBeTruthy();
    expect(screen.getByText(/Learn more/)).toBeTruthy();
    await copy('Plan ahead\n\n#save #plan');
    click('Use in Post');
    expect(io.compose).toHaveBeenCalledWith('linkedin', 'Plan ahead', ['save', 'plan']);
  });

  it('warns on excessive copy and replaces the draft when regenerated', async () => {
    const long = {
      ...post,
      content: 'Long copy',
      hashtags: [],
      callToAction: null,
      withinLimit: false,
      characterCount: 3001,
    };
    io.text.mockResolvedValueOnce({ success: true, data: { posts: [long] } });
    render(<AIContentGenerator />);
    fill(/Benefits of tax/, 'Budgeting');
    click('Generate Content');
    expect(await screen.findByText('Over limit')).toBeTruthy();
    expect(screen.queryByText('Use in Post')).toBeNull();
    await copy('Long copy');
    click('Regenerate');
    expect(await screen.findByText(post.content)).toBeTruthy();
    expect(screen.queryByText('Over limit')).toBeNull();
  });

  it.each([AIContentGenerator, AIArticleRepurposer])(
    'distinguishes service failure from missing configuration in %s',
    async (Tool) => {
      const refetchStatus = vi.fn();
      io.ai.mockReturnValue({ statusLoading: true });
      const { rerender } = render(<Tool />);
      expect(screen.getByLabelText('Checking the AI service')).toBeTruthy();
      io.ai.mockReturnValue({ statusError: 'Unavailable', refetchStatus });
      rerender(<Tool />);
      click('Try again');
      expect(refetchStatus).toHaveBeenCalledOnce();
      io.ai.mockReturnValue({ isConfigured: false });
      await act(async () => rerender(<Tool />));
      expect(screen.getByText('AI content generation is not set up')).toBeTruthy();
      expect(io.text).not.toHaveBeenCalled();
    },
  );
});

describe('Turning articles into posts', () => {
  it('retries unavailable publications and handles empty results', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    io.get.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({});
    render(<AIArticleRepurposer />);
    expect(await screen.findByText(/Unable to load articles/)).toBeTruthy();
    click('Retry');
    expect(await screen.findByText(/No published articles found/)).toBeTruthy();
    expect(io.get).toHaveBeenCalledWith('/publications/articles?status=published');
  });

  it('strips markup and passes selected channels, article settings and image style to bundle generation', async () => {
    render(<AIArticleRepurposer onUseContent={io.compose} />);
    await screen.findByText(article.title);
    fill(/Search articles/, 'unknown');
    expect(screen.getByText('No articles match your search.')).toBeTruthy();
    fill(/Search articles/, 'BUDGET');
    click(/Budget basics/);
    click('LinkedIn');
    expect(button('Repurpose Article').hasAttribute('disabled')).toBe(true);
    click('LinkedIn');
    check('Include hashtags');
    check('Include call-to-action');
    check('Generate with Branded Image');
    await select(0, /Educational/);
    await select(1, /Engagement/);
    await select(2, /Abstract/);
    await select(3, /Instagram/);
    click('Repurpose as Bundle');
    const preview = await screen.findByRole('img', { name: 'AI-generated for instagram' });
    expect(preview.getAttribute('src')).toBe(image.signedUrl);
    expect(io.bundle.mock.calls[0][0]).toMatchObject({
      text: {
        platforms: ['linkedin'],
        articleTitle: article.title,
        articleContent: 'Set a goal.',
        tone: 'educational',
        goal: 'engagement',
        includeHashtags: false,
        includeCTA: false,
      },
      image: { topic: article.title, platform: 'instagram', style: 'abstract' },
    });
    for (const action of screen.getAllByRole('button', { name: 'Use in Post' }))
      fireEvent.click(action);
    expect(io.compose).toHaveBeenCalledTimes(2);
    expect(io.compose).toHaveBeenCalledWith('linkedin', post.content, post.hashtags);
    await copy('Plan ahead\n\n#save #plan');
    check('Generate with Branded Image');
    click('Repurpose Article');
    await waitFor(() => expect(screen.queryByRole('img')).toBeNull());
    expect(io.text).toHaveBeenCalledOnce();
  });

  it('caps plain text from older articles and allows deselection', async () => {
    io.get.mockResolvedValueOnce({ data: [{ ...article, body: null, content: 'a'.repeat(8200) }] });
    render(<AIArticleRepurposer />);
    fireEvent.click(await screen.findByText(article.title));
    click('Repurpose Article');
    await screen.findByText(post.content);
    expect(io.text.mock.calls[0][0].articleContent).toBe('a'.repeat(8000));
    click(/Budget basics/);
    expect(screen.queryByRole('button', { name: 'Repurpose Article' })).toBeNull();
  });
});

describe('Generation history', () => {
  it('retries both histories after a partial failure', () => {
    const refetchHistory = vi.fn(),
      refetchImageHistory = vi.fn();
    io.ai.mockReturnValue({ imageHistoryLoading: true });
    const { rerender } = render(<AIGenerationHistory />);
    expect(screen.getByLabelText('Loading history')).toBeTruthy();
    io.ai.mockReturnValue({ imageHistoryError: 'offline', refetchHistory, refetchImageHistory });
    rerender(<AIGenerationHistory />);
    click('Try again');
    expect(refetchImageHistory).toHaveBeenCalledOnce();
    expect(refetchHistory).toHaveBeenCalledOnce();
  });
  it('previews four tags but copies and transfers the full list', async () => {
    const hashtags = ['one', 'two', 'three', 'four', 'five'];
    const record = {
      id: 'draft',
      createdAt: new Date().toISOString(),
      input: { topic: 'A'.repeat(90), tone: 'friendly' },
      result: { posts: [{ ...post, hashtags }] },
    };
    io.ai.mockReturnValue({ ...defaults, history: [record] });
    render(<AIGenerationHistory onUseText={io.compose} />);
    expect(screen.getByText('A'.repeat(80) + '...')).toBeTruthy();
    expect(screen.getByText('Just now')).toBeTruthy();
    expect(screen.getByText('#four')).toBeTruthy();
    expect(screen.queryByText('#five')).toBeNull();
    click('Use');
    expect(io.compose).toHaveBeenCalledWith('linkedin', post.content, hashtags);
    await copy('Plan ahead\n\n#one #two #three #four #five');
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Images/ }));
    expect(screen.getByText('No image generation history yet.')).toBeTruthy();
  });

  it('passes the same image from grid and list, revokes download URLs and reports failures', async () => {
    const fetchBlob = vi
      .fn()
      .mockResolvedValueOnce(new Response('bytes'))
      .mockRejectedValueOnce(new Error('offline'));
    const revoke = vi.fn();
    vi.stubGlobal('fetch', fetchBlob);
    vi.stubGlobal(
      'URL',
      class extends URL {
        static createObjectURL() {
          return 'blob:preview';
        }
        static revokeObjectURL = revoke;
      },
    );
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const empty = { ...images, id: 'empty', result: { images: [] } };
    io.ai.mockReturnValue({ ...defaults, imageHistory: [empty, images] });
    render(<AIGenerationHistory onUseImage={io.compose} />);
    expect(screen.getByRole('img').getAttribute('src')).toBe(image.signedUrl);
    click('Use');
    const [grid, list, save] = screen.getAllByRole('button', { name: '' });
    fireEvent.click(save);
    await waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:preview'));
    expect(download).toHaveBeenCalledOnce();
    expect(fetchBlob).toHaveBeenCalledWith(image.signedUrl);
    expect(io.success).toHaveBeenCalledWith('Image downloaded');
    fireEvent.click(list);
    expect(screen.getByText('Spring')).toBeTruthy();
    click('Use in Post');
    expect(io.compose).toHaveBeenCalledTimes(2);
    expect(io.compose).toHaveBeenCalledWith(image.signedUrl, image.storagePath, image.platform);
    click('Download');
    await waitFor(() => expect(io.error).toHaveBeenCalledWith('Failed to download image'));
    expect(download).toHaveBeenCalledOnce();
    fireEvent.click(grid);
    expect(screen.queryByText('Spring')).toBeNull();
  });
});
