import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import type { Article, Category } from '../../types';
import { ArticleEmailEngagementPanel } from '../ArticleEmailEngagementPanel';
import { ArticlePreview } from '../ArticlePreview';
import { ContentAnalytics } from '../ContentAnalytics';

const api = vi.hoisted(() => ({
  getEmailEngagementSummary: vi.fn(),
  getArticleEmailEngagement: vi.fn(),
  getNotificationProcessorStatus: vi.fn(),
  retryUndeliveredArticleNotifications: vi.fn(),
}));
vi.mock('../../api', () => ({ PublicationsAPI: { Articles: api } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const now = '2026-05-15T12:00:00Z';
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('email delivery', () => {
  const campaign = {
    articleId: 'a',
    articleTitle: 'Tax guide',
    campaignStatus: 'completed_with_failures',
    publishUndelivered: 2,
    sent: 4,
    opened: 3,
    read: 1,
    lastActivityAt: now,
  };
  beforeEach(() => {
    vi.resetAllMocks();
    api.getEmailEngagementSummary.mockResolvedValue([campaign]);
    api.getNotificationProcessorStatus.mockResolvedValue(null);
  });

  it('separates processor warnings from the aggregate open and read rates', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(now));
    api.getNotificationProcessorStatus.mockResolvedValue({
      mode: 'cron',
      lastHeartbeatAt: now,
      lastSuccessAt: '2026-05-15T10:30:00Z',
      lastError: 'Provider offline',
      stuckJobCount: 1,
      staleJobThresholdMs: 300000,
      stuckJobs: [
        {
          id: 'j',
          articleTitle: 'Quarterly report',
          pendingCountEstimate: 6,
          phase: 'publish',
          lastProgressAt: '2026-05-15T11:54:00Z',
        },
      ],
    });
    api.getEmailEngagementSummary.mockResolvedValue([
      campaign,
      {
        articleId: 'b',
        articleTitle: 'Older',
        campaignStatus: 'completed',
        sent: 6,
        read: 1,
        opened: NaN,
      },
    ]);
    render(<ArticleEmailEngagementPanel />);
    expect(await screen.findByText('30.0%')).toBeTruthy();
    expect(screen.getByText('20.0%')).toBeTruthy();
    expect(screen.getByText('Provider offline')).toBeTruthy();
    expect(screen.getByText('1.5 h ago')).toBeTruthy();
    expect(screen.getByText(/6 remaining, last progress 6 min ago/)).toBeTruthy();
  });

  it('recovers summary errors, loads despite processor failure and prevents a deleted resend', async () => {
    api.getNotificationProcessorStatus.mockRejectedValue(new Error('Unavailable'));
    api.getEmailEngagementSummary
      .mockRejectedValueOnce('Unavailable')
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { ...campaign, isDeleted: true, deletedAt: now, campaignStatus: 'queue_failed' },
      ]);
    render(<ArticleEmailEngagementPanel />);
    await screen.findByRole('alert');
    click('Try again');
    await screen.findByText('No tracked article sends yet');
    click('Show Deleted');
    await screen.findByText('deleted article');
    expect(api.getEmailEngagementSummary).toHaveBeenLastCalledWith({ includeDeleted: true });
    expect(screen.queryByText('Re-send all')).toBeNull();
    click('Hide Deleted');
    await screen.findByText('Re-send all');
    expect(api.getEmailEngagementSummary).toHaveBeenLastCalledWith({ includeDeleted: false });
  });

  it('retries loading individual recipients, then refreshes the open campaign after a publish blast', async () => {
    const states = ['sent', 'failed_retryable', 'failed_terminal', 'pending', 'sending', 'failed'];
    const recipients = states.map((deliveryStatus, i) => ({
      deliveryStatus,
      token: String(i),
      recipientEmail: 'test' + i + '@example.test',
      source: 'publish',
    }));
    api.getArticleEmailEngagement
      .mockRejectedValueOnce(new Error('Details offline'))
      .mockResolvedValue({
        summary: { ...campaign, lastError: 'Check recipients' },
        recipients: [
          {
            ...recipients[0],
            source: 'reshare',
            recipientName: 'Example',
            openedAt: now,
            openCount: 4,
            readAt: now,
            readCount: 2,
            lastReadAt: now,
          },
          { ...recipients[1], deliveryError: 'Temporary error' },
          ...recipients.slice(2),
        ],
      });
    api.retryUndeliveredArticleNotifications.mockResolvedValue({
      mode: 'blast_all',
      blastRecipientCount: 5,
      recipientCount: 1,
    });
    render(<ArticleEmailEngagementPanel />);
    await screen.findByText('Tax guide');
    click('View Recipients');
    await screen.findByText('Unable to load recipient activity');
    click('Try again');
    await screen.findByText('Temporary error');
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText('Reshare')).toBeTruthy();
    expect(dialog.getByText('4 event(s)')).toBeTruthy();
    expect(dialog.getByText('2 event(s)')).toBeTruthy();
    click('Retry undelivered (2)');
    await waitFor(() => expect(api.getArticleEmailEngagement).toHaveBeenCalledTimes(3));
    expect(api.retryUndeliveredArticleNotifications).toHaveBeenCalledWith('a', {
      source: 'publish',
      blastAll: true,
    });
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('1 still queued'));
    await screen.findByText('Check recipients');
    fireEvent.click(dialog.getByText('Close', { selector: 'button' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each([
    [{ mode: 'blast_all', blastRecipientCount: 3, recipientCount: 0 }, 'Re-sent to 3'],
    [{ mode: 'blast_all' }, 'Publish blast completed'],
    [{ kind: 'publish', pendingCount: 2 }, 'Resumed publish delivery for 2'],
    [{ recipientCount: 3 }, 'Queued retry for 3'],
  ] as const)('reports the actual resend outcome %j', async (result, notice) => {
    api.retryUndeliveredArticleNotifications.mockResolvedValue(result);
    render(<ArticleEmailEngagementPanel />);
    await screen.findByText('Tax guide');
    click('Re-send all');
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(expect.stringContaining(notice)),
    );
    expect(api.getEmailEngagementSummary).toHaveBeenCalledTimes(2);
  });

  it('leaves resend available on failure and warns when no recipients remain', async () => {
    api.retryUndeliveredArticleNotifications
      .mockRejectedValueOnce(new Error('Retry failed'))
      .mockResolvedValue({ recipientCount: 0 });
    render(<ArticleEmailEngagementPanel />);
    await screen.findByText('Tax guide');
    click('Re-send all');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Retry failed'));
    click('Re-send all');
    await waitFor(() =>
      expect(toast.info).toHaveBeenCalledWith(expect.stringContaining('No undelivered')),
    );
  });

  it('coalesces background refreshes and stops polling when the tab is hidden', async () => {
    vi.useFakeTimers();
    const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const { unmount } = render(<ArticleEmailEngagementPanel />);
    await act(() => vi.advanceTimersByTimeAsync(30000));
    expect(api.getEmailEngagementSummary).toHaveBeenCalledTimes(1);
    state.mockReturnValue('visible');
    fireEvent(document, new Event('visibilitychange'));
    fireEvent(window, new Event('focus'));
    fireEvent(window, new CustomEvent('publications:email-engagement-changed'));
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(api.getEmailEngagementSummary).toHaveBeenCalledTimes(2);
    fireEvent(window, new Event('focus'));
    unmount();
    await vi.advanceTimersByTimeAsync(30000);
    expect(api.getEmailEngagementSummary).toHaveBeenCalledTimes(2);
  });
});

describe('article preview', () => {
  const draft = { category_id: 'c', type_id: 't', title: '', is_featured: true };
  it('converts Markdown list transitions and keeps the article header separate from its body', () => {
    const body = [
      '# Section\n## Subsection\n### Details',
      '- One\n* Two\n1. Step\n2. End\n- Extra\n\n1. Number',
      '> Quote',
      'Introduction with **bold text** and a [link](https://example.test/) for more details.',
      'Tip: Read the fine print\n- Last',
    ].join('\n');
    const onClose = vi.fn();
    const article = { ...draft, body, content: 'Old copy', reading_time_minutes: 3 };
    const { unmount } = render(
      <ArticlePreview categories={[]} article={article} onClose={onClose} />,
    );
    const container = screen.getByRole('dialog', { name: 'Article preview' });
    expect(screen.getByText('Untitled Article')).toBeTruthy();
    expect(screen.getByText('3 min read')).toBeTruthy();
    expect(screen.queryByText('Old copy')).toBeNull();
    expect(screen.getByRole('link', { name: 'link' }).getAttribute('href')).toBe(
      'https://example.test/',
    );
    expect(screen.getByText('bold text').tagName).toBe('STRONG');
    expect(container.querySelector('blockquote')?.textContent).toBe('Quote');
    expect([...container.querySelectorAll('ol,ul')].map((list) => list.childElementCount)).toEqual([
      2, 2, 1, 1, 1,
    ]);
    click('Close Preview');
    expect(onClose).toHaveBeenCalledOnce();
    unmount();
    expect(document.body.style.overflow).toBe('');
  });

  it.each([
    '<!DOCTYPE html><html><head><title>Internal</title></head><body>',
    '<html><head><title>Internal</title></head>',
    '<!-- imported -->',
  ])('sanitizes imported markup starting with %s', (prefix) => {
    const body =
      prefix + '<p>Important: Review annually</p><script>unwanted()</script></body></html>';
    const article = { ...draft, title: 'ISA', hero_image_url: '/a.jpg', body, is_featured: false };
    render(<ArticlePreview categories={[]} article={article} onClose={vi.fn()} />);
    const container = screen.getByRole('dialog', { name: 'Article preview' });
    expect(container.querySelector('script,title')).toBeNull();
    expect(
      screen.getByText('Important: Review annually').classList.contains('preview-callout'),
    ).toBe(true);
    expect(screen.getByRole('img', { name: 'ISA' })).toBeTruthy();
  });
  it('prompts the author when the draft has no body', () => {
    render(<ArticlePreview categories={[]} article={draft} onClose={vi.fn()} />);
    expect(screen.getByText('No content to preview yet.')).toBeTruthy();
  });
});

it('recalculates the article ranking and counts by date without changing the 30-day trend', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(now));
  const draft = { status: 'draft', created_at: now, category_id: 'c' };
  const published = { ...draft, status: 'published', published_at: now };
  const articles = [
    { ...published, title: 'Recent', id: '1', view_count: 24, is_featured: true },
    { ...published, title: 'Older', id: '2', published_at: '2026-04-07', view_count: 80 },
    { ...published, title: 'Oldest', id: '3', published_at: '2026-04-01', category_id: 'unknown' },
    ...Array.from({ length: 11 }, (_, i) => ({ ...draft, id: 'd' + i })),
  ] as Article[];
  const categories = [{ id: 'c', name: 'Planning' }] as Category[];
  const { container } = render(
    <MemoryRouter>
      <ContentAnalytics articles={articles} categories={categories} />
    </MemoryRouter>,
  );
  expect(screen.getByText('Total views').nextElementSibling?.textContent).toBe('104');
  expect(screen.getByText('-50% vs previous 30 days')).toBeTruthy();
  expect(screen.getAllByText(/^(Older|Recent|Oldest)$/).map((n) => n.textContent)).toEqual([
    'Older',
    'Recent',
    'Oldest',
  ]);
  const charts = container.querySelectorAll('svg.select-none');
  fireEvent.mouseMove(charts[0], { clientX: 384, clientY: 74 });
  expect(screen.getByText('Created:').nextElementSibling?.textContent).toBe('14');
  fireEvent.mouseLeave(charts[0]);
  expect(screen.queryByText('Created:')).toBeNull();
  const arcs = charts[1].querySelectorAll('path');
  fireEvent.mouseEnter(arcs[0]);
  expect(arcs[1].getAttribute('opacity')).toBe('0.5');
  fireEvent.mouseLeave(arcs[0]);
  expect(arcs[1].getAttribute('opacity')).toBe('1');
  fireEvent.mouseDown(screen.getByRole('tab', { name: '7 days' }), { button: 0 });
  expect(screen.queryByText('Older')).toBeNull();
  expect(screen.getByText('24 avg / article')).toBeTruthy();
  expect(screen.getByText('-50% vs previous 30 days')).toBeTruthy();
});

it('shows separate empty states when no categories or published articles exist', () => {
  const { container } = render(
    <MemoryRouter>
      <ContentAnalytics articles={[]} categories={[]} />
    </MemoryRouter>,
  );
  const axis = container.querySelectorAll('svg.select-none text[text-anchor="end"]');
  expect([...axis].map((label) => label.textContent)).toEqual(['0', '1']);
  expect(screen.getByText('No category data yet')).toBeTruthy();
  expect(screen.getByText('No published articles yet')).toBeTruthy();
  expect(screen.getByText('+0% vs previous 30 days')).toBeTruthy();
});
