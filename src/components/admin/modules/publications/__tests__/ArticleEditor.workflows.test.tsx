import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { DataRouter } from '@/test/DataRouter';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ArticleEditor } from '../ArticleEditor';
import type { Article } from '../types';

const api = vi.hoisted(() => ({
  getArticle: vi.fn(),
  createArticle: vi.fn(),
  updateArticle: vi.fn(),
  publishArticle: vi.fn(),
  getNotificationCampaign: vi.fn(),
  getNotificationJob: vi.fn(),
}));
vi.mock('../api', () => ({ PublicationsAPI: { Articles: api } }));
vi.mock('../hooks', async () => ({
  ...(await import('../hooks/useArticleForm')),
  ...(await import('../hooks/useArticleActions')),
  useCategories: () => ({ categories: [{ id: 'news', name: 'News' }] }),
  useTypes: () => ({ types: [{ id: 'learn', name: 'Insights & Education' }] }),
}));
vi.mock('../RichTextEditor', () => ({ RichTextEditor: () => null }));
type UploadProps = { label: string; onUploadStateChange: (busy: boolean) => void };
vi.mock('../ImageUploader', () => ({
  ImageUploader: ({ label, onUploadStateChange }: UploadProps) => (
    <button onClick={() => onUploadStateChange(true)}>Upload {label}</button>
  ),
}));
vi.mock('../components/VersionHistory', () => ({
  VersionHistory: ({ onRestore }: { onRestore: () => void }) => (
    <button onClick={onRestore}>Restore</button>
  ),
}));
const success = vi.hoisted(() => vi.fn());
vi.mock('sonner', () => ({ toast: { success } }));

const article = {
  id: 'existing',
  title: 'Planning ahead',
  slug: 'planning',
  category_id: 'news',
  type_id: 'learn',
  body: '<p>Work out the monthly amount required to reach each goal.</p>',
  excerpt: 'Steps to take today',
  is_featured: false,
  status: 'draft',
  created_at: '2025-01-01',
  updated_at: '2025-02-01',
} satisfies Article;
const generated = {
  title: article.title,
  excerpt: article.excerpt,
  body: article.body,
  suggestedSlug: 'planning-guide',
  suggestedMetaDescription: 'Plan with confidence',
  readingTimeMinutes: 7,
  tokensUsed: 42,
  categoryId: 'news',
  suggestedHeroImageUrl: '/hero.png',
  suggestedThumbnailUrl: '/thumb.png',
};
const events = { onBack: vi.fn(), onSaved: vi.fn() };
const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const fill = (placeholder: RegExp, value: string) =>
  fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });
const tab = (name: string) => fireEvent.mouseDown(screen.getByRole('tab', { name }));
const draft = { aiGeneratedResult: generated };
function editor(seed: Partial<ComponentProps<typeof ArticleEditor>> = { article }) {
  render(<ArticleEditor {...events} {...seed} />, { wrapper: DataRouter });
}
function schedule() {
  fireEvent.keyDown(button('More article actions'), { key: 'Enter' });
  fireEvent.click(screen.getByRole('menuitem', { name: 'Schedule' }));
}
const notify = () => screen.getByRole('checkbox', { name: /Notify newsletter subscribers/ });
async function publish() {
  click('Publish');
  fireEvent.click(notify());
  await act(async () => {
    click('Publish now');
  });
}
async function scheduleFor(local: string) {
  schedule();
  fireEvent.change(screen.getByLabelText(/Publication Date & Time/), { target: { value: local } });
  await act(async () => {
    click('Schedule');
  });
}
const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  vi.resetAllMocks();
  api.createArticle.mockResolvedValue({ ...article, id: 'new' });
  api.updateArticle.mockResolvedValue(article);
  api.publishArticle.mockResolvedValue({});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('Draft validation and editing', () => {
  it('blocks saving, publishing and scheduling invalid content before any write', () => {
    editor({});
    fill(/Enter article title/, 'Hi');
    click('Save draft');
    expect(screen.getByText(/Title must be at least/)).toBeTruthy();
    expect(screen.getByText(/Article body must be/)).toBeTruthy();
    expect(screen.getByText(/Please select a category/)).toBeTruthy();
    click('Publish');
    schedule();
    expect(screen.queryByText('Schedule Publication')).toBeNull();
    // Each line goes when what it asks for is there.
    fill(/Enter article title/, 'A title');
    expect(screen.getByRole('alert').textContent).toMatch(/Article body must be/);
    expect(screen.queryByText(/Title must be at least/)).toBeNull();
    expect(api.publishArticle).not.toHaveBeenCalled();
    expect(api.createArticle).not.toHaveBeenCalled();
  });

  it('starts a draft from a template, previews it and saves its SEO metadata', async () => {
    const initialTemplate = {
      ...article,
      name: 'Template',
      description: 'Notes',
      tags: [],
      is_system: true,
      sort_order: 1,
      is_active: true,
    };
    editor({ initialTemplate });
    fill(/Enter article title/, 'A New Goal');
    fill(/Brief summary/, article.excerpt);
    expect(screen.getByDisplayValue('a-new-goal')).toBeTruthy();
    tab('Preview');
    expect(screen.getByText('A New Goal')).toBeTruthy();
    click('Close Preview');
    tab('SEO & meta');
    fill(/use article title/, 'Goals');
    fill(/use excerpt/, 'Steps');
    fill(/original-article/, 'https://example.org/post');
    click('Save draft');
    expect(await screen.findByText('Article created successfully')).toBeTruthy();
    expect(api.createArticle.mock.calls[0][0]).toMatchObject({
      body: article.body,
      category_id: 'news',
      type_id: 'learn',
      seo_title: 'Goals',
      seo_description: 'Steps',
      seo_canonical_url: 'https://example.org/post',
    });
    expect(events.onSaved).toHaveBeenCalledOnce();
  });

  it('requires confirmation before discarding unsaved changes', () => {
    editor();
    expect(button('Save draft').hasAttribute('disabled')).toBe(true);
    fill(/Optional subtitle/, 'Personal goals');
    click('Back to articles');
    click('Stay on Page');
    expect(events.onBack).not.toHaveBeenCalled();
    click('Back to articles');
    click('Discard Changes');
    expect(events.onBack).toHaveBeenCalledOnce();
  });

  it.each(['Hero Image', 'Thumbnail Image'])('disables writes during a %s upload', (label) => {
    editor(draft);
    click('Upload ' + label);
    const actions = screen.getAllByRole('button', { name: 'Uploading image' });
    expect(actions).toHaveLength(2);
    expect(actions.every((b) => b.hasAttribute('disabled'))).toBe(true);
  });

  it('updates a published article in place, retaining its slug and publication state', async () => {
    editor({ article: { ...article, status: 'published' } });
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
    fill(/Enter article title/, 'Revised title');
    click('Update article');
    expect(await screen.findByText('Article saved successfully')).toBeTruthy();
    const live = api.updateArticle.mock.calls[0][0];
    expect(live).toMatchObject({ title: 'Revised title', slug: 'planning' });
    expect(live).not.toHaveProperty('status');
    expect(success).toHaveBeenCalledWith(expect.stringContaining('now live'));
    expect(events.onSaved).not.toHaveBeenCalled();
  });

  it('preserves edits when the server refuses save access', async () => {
    api.updateArticle.mockRejectedValueOnce(new Error('Permission denied'));
    editor();
    fill(/Optional subtitle/, 'Unsaved title');
    click('Save draft');
    expect(await screen.findAllByText('Permission denied')).not.toHaveLength(0);
    expect(screen.getByDisplayValue('Unsaved title')).toBeTruthy();
    expect(events.onSaved).not.toHaveBeenCalled();
  });

  it('shows a restored version as saved, and saves later edits over it', async () => {
    api.getArticle.mockResolvedValue({
      ...article,
      title: 'Restored',
      body: null,
      content: article.body,
      featured_image: '/legacy.png',
      seo_description: 'Legacy',
      updated_at: '2025-03-01',
    });
    editor();
    click('History');
    click('Restore');
    expect(await screen.findByDisplayValue('Restored')).toBeTruthy();
    expect(api.getArticle).toHaveBeenCalledWith(article.id);
    expect(screen.queryByText(/Unsaved changes/)).toBeNull();
    expect(button('Save draft').hasAttribute('disabled')).toBe(true);
    fill(/Enter article title/, 'Restored, then edited');
    click('Save draft');
    expect(await screen.findByText('Article saved successfully')).toBeTruthy();
    expect(api.updateArticle.mock.calls[0][0]).toMatchObject({
      id: article.id,
      title: 'Restored, then edited',
      body: article.body,
      hero_image_url: '/legacy.png',
      seo_description: 'Legacy',
      expected_updated_at: '2025-03-01',
    });
    expect(events.onSaved).toHaveBeenCalledOnce();
  });
});

describe('Saving without being asked', () => {
  beforeEach(() => vi.useFakeTimers());

  it('saves a draft after a pause and leaves the editor open', async () => {
    api.updateArticle.mockImplementation(async () => ({
      ...article,
      updated_at: new Date().toISOString(),
    }));
    editor();
    fill(/Optional subtitle/, 'Half a thought');
    await advance(30_000);
    expect(api.updateArticle.mock.calls[0][0]).toMatchObject({
      id: article.id,
      subtitle: 'Half a thought',
    });
    expect(events.onSaved).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('Half a thought')).toBeTruthy();
    expect(button('Save draft').hasAttribute('disabled')).toBe(true);
    expect(screen.getByText(/Saved just now/)).toBeTruthy();
  });

  it('leaves a live article alone until the author presses Update article', async () => {
    editor({ article: { ...article, status: 'published' } });
    fill(/Optional subtitle/, 'Half a thought');
    await advance(120_000);
    expect(api.updateArticle).not.toHaveBeenCalled();
    expect(button('Update article').hasAttribute('disabled')).toBe(false);
  });

  it('says so when it cannot save, and keeps the text', async () => {
    api.updateArticle.mockRejectedValue(new Error('Permission denied'));
    editor();
    fill(/Optional subtitle/, 'Half a thought');
    await advance(30_000);
    expect(screen.getAllByText('Permission denied')).not.toHaveLength(0);
    expect(screen.getByDisplayValue('Half a thought')).toBeTruthy();
    expect(button('Save draft').hasAttribute('disabled')).toBe(false);
  });
});

describe('Publishing and subscriber consent', () => {
  it('saves pending edits first, clearing an earlier opt-in when the author cancels', async () => {
    editor();
    fill(/Optional subtitle/, 'New details');
    click('Publish');
    fireEvent.click(notify());
    click('Cancel');
    click('Publish');
    expect(notify().getAttribute('aria-checked')).toBe('false');
    click('Publish now');
    expect(await screen.findByText('Article published successfully')).toBeTruthy();
    expect(api.updateArticle.mock.calls[0][0].subtitle).toBe('New details');
    expect(api.updateArticle).toHaveBeenCalledBefore(api.publishArticle);
    expect(api.publishArticle).toHaveBeenCalledWith(article.id, { notify_subscribers: false });
    expect(events.onSaved).toHaveBeenCalledOnce();
  });

  it('creates a generated article before publishing, retaining the suggested slug and artwork', async () => {
    editor(draft);
    fill(/Enter article title/, 'Changed title');
    await publish();
    expect(api.createArticle.mock.calls[0][0]).toMatchObject({
      slug: 'planning-guide',
      reading_time_minutes: 7,
      seo_description: 'Plan with confidence',
      hero_image_url: '/hero.png',
      thumbnail_image_url: '/thumb.png',
      category_id: 'news',
      type_id: 'learn',
    });
    expect(api.createArticle).toHaveBeenCalledBefore(api.publishArticle);
    expect(api.publishArticle).toHaveBeenCalledWith('new', { notify_subscribers: true });
    expect(events.onSaved).toHaveBeenCalledOnce();
  });

  it('does not report success or poll delivery when publish permission is refused', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    api.publishArticle.mockRejectedValueOnce(new Error('Publish access denied'));
    editor();
    await publish();
    expect(screen.getByText('Publish access denied')).toBeTruthy();
    expect(api.updateArticle).not.toHaveBeenCalled();
    expect(api.getNotificationCampaign).not.toHaveBeenCalled();
    expect(events.onSaved).not.toHaveBeenCalled();
  });

  it.each([true, false])('reports a queue failure (existing %s)', async (existing) => {
    api.publishArticle.mockResolvedValueOnce({ notificationError: 'No delivery slot' });
    editor(existing ? { article } : draft);
    await publish();
    expect(screen.getByText('No delivery slot')).toBeTruthy();
    expect(screen.getByText(/Article published, but newsletter delivery/)).toBeTruthy();
    expect(events.onSaved).not.toHaveBeenCalled();
  });

  const campaign = {
    id: 'campaign',
    intendedRecipientCount: 12,
    processedCount: 4,
    pendingCount: 5,
    sendingCount: 2,
    failedRetryableCount: 1,
    sentCount: 4,
    failedTerminalCount: 0,
    progressPercent: 33,
  };
  it.each([true, false])('polls campaign before job (existing %s)', async (existing) => {
    const queued = { ...campaign, status: 'queued' };
    api.publishArticle.mockResolvedValueOnce({
      notificationCampaign: queued,
      notificationJob: { id: 'job' },
    });
    const done = { ...campaign, status: 'completed', processedCount: 12, progressPercent: 100 };
    api.getNotificationCampaign.mockResolvedValueOnce(queued).mockResolvedValue(done);
    editor(existing ? { article } : draft);
    vi.useFakeTimers();
    await publish();
    expect(screen.getByText('4 / 12')).toBeTruthy();
    expect(screen.getByText('8')).toBeTruthy();
    expect(api.getNotificationJob).not.toHaveBeenCalled();
    await advance(2000);
    expect(screen.getByText('12 / 12')).toBeTruthy();
    click('Done');
    expect(events.onSaved).toHaveBeenCalledOnce();
  });

  it('does not take the article offline again while the summary is on screen', async () => {
    const done = { ...campaign, status: 'completed' };
    api.publishArticle.mockResolvedValueOnce({ notificationCampaign: done });
    api.getNotificationCampaign.mockResolvedValue(done);
    editor();
    fill(/Optional subtitle/, 'New details');
    vi.useFakeTimers();
    await publish();
    api.updateArticle.mockClear();
    await advance(60_000);
    expect(screen.getByText('Publish summary')).toBeTruthy();
    expect(api.updateArticle).not.toHaveBeenCalledWith(
      expect.objectContaining({ status: 'draft' }),
    );
  });

  it.each([true, false])('retries a failed job poll (existing %s)', async (existing) => {
    const job = { id: 'job', status: 'processing', recipientCount: 9, processedCount: 1 };
    api.publishArticle.mockResolvedValueOnce({ notificationJob: job });
    api.getNotificationJob.mockRejectedValueOnce(new Error('Try later')).mockResolvedValue(job);
    editor(existing ? { article } : draft);
    vi.useFakeTimers();
    await publish();
    expect(screen.getByText('Try later')).toBeTruthy();
    await advance(4000);
    expect(api.getNotificationJob).toHaveBeenCalledTimes(2);
    click('Continue in background');
    await advance(5000);
    expect(api.getNotificationJob).toHaveBeenCalledTimes(2);
    expect(events.onSaved).toHaveBeenCalledOnce();
  });
});

it.each([true, false])('schedules without email (existing %s)', async (existing) => {
  editor(existing ? { article } : draft);
  schedule();
  expect(button('Schedule').hasAttribute('disabled')).toBe(true);
  fireEvent.change(screen.getByLabelText(/Publication Date & Time/), {
    target: { value: '2035-01-01T09:30' },
  });
  fireEvent.click(notify());
  click('Schedule');
  await screen.findByText(/scheduled successfully/i);
  expect(api.updateArticle).toHaveBeenCalledWith({
    id: existing ? 'existing' : 'new',
    // 09:30 in South Africa, as a moment: the server that compares it runs on UTC.
    scheduled_for: '2035-01-01T07:30:00.000Z',
    status: 'scheduled',
    notify_on_publish: false,
  });
  expect(events.onSaved).toHaveBeenCalledOnce();
});

it('stores what is on screen before scheduling it', async () => {
  editor({ article });
  fill(/Optional subtitle/, 'The corrected figures');
  await scheduleFor('2035-01-01T09:30');
  const [content, time] = api.updateArticle.mock.calls.map(([sent]) => sent);
  expect(content).toMatchObject({ id: 'existing', subtitle: 'The corrected figures' });
  expect(time).toMatchObject({ id: 'existing', status: 'scheduled' });
});

it('does not schedule the old text when the new text could not be saved', async () => {
  api.updateArticle.mockRejectedValueOnce(new Error('Permission denied'));
  editor({ article });
  fill(/Optional subtitle/, 'The corrected figures');
  await scheduleFor('2035-01-01T09:30');
  expect(screen.getAllByText('Permission denied')).not.toHaveLength(0);
  expect(api.updateArticle).toHaveBeenCalledTimes(1);
  expect(events.onSaved).not.toHaveBeenCalled();
});

it.each(['publish', 'schedule'])(
  'carries on with a new article when its %s failed',
  async (step) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const refused = step === 'publish' ? api.publishArticle : api.updateArticle;
    refused.mockRejectedValueOnce(new Error('Connection lost'));
    const attempt = () => (step === 'publish' ? publish() : scheduleFor('2035-01-01T09:30'));
    editor(draft);
    await attempt();
    expect(screen.getByText('Connection lost')).toBeTruthy();
    await attempt();
    expect(events.onSaved).toHaveBeenCalledOnce();
    expect(api.createArticle).toHaveBeenCalledOnce();
  },
);

it('refuses a publication time that has passed, which would publish at once', () => {
  editor({ article });
  schedule();
  fireEvent.change(screen.getByLabelText(/Publication Date & Time/), {
    target: { value: '2020-01-01T09:30' },
  });
  expect(screen.getByText('Choose a time in the future.')).toBeTruthy();
  expect(button('Schedule').hasAttribute('disabled')).toBe(true);
});
