/**
 * ArticleEmailEngagementPanel — the Status chip.
 *
 * An article published to the website without "Notify newsletter subscribers"
 * has no publish campaign. Its chip used to fall back to "queued", which read
 * as if an email were about to go out; it must say the article was not emailed.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ArticleEmailEngagementSummary } from '../../types';

const { getEmailEngagementSummary, getArticleEmailEngagement } = vi.hoisted(() => ({
  getEmailEngagementSummary: vi.fn(),
  getArticleEmailEngagement: vi.fn(),
}));

vi.mock('../../api', () => ({
  PublicationsAPI: {
    Articles: {
      getEmailEngagementSummary,
      getNotificationProcessorStatus: vi.fn().mockResolvedValue(null),
      getArticleEmailEngagement,
      retryUndeliveredArticleNotifications: vi.fn(),
    },
  },
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { ArticleEmailEngagementPanel } from '../ArticleEmailEngagementPanel';

function summary(
  overrides: Partial<ArticleEmailEngagementSummary> & { articleId: string; articleTitle: string },
): ArticleEmailEngagementSummary {
  return {
    articleSlug: overrides.articleId,
    publishedAt: '2026-09-20T08:00:00.000Z',
    campaignId: null,
    campaignStatus: null,
    pending: 0,
    sent: 0,
    failed: 0,
    undelivered: 0,
    publishPending: 0,
    publishFailed: 0,
    publishUndelivered: 0,
    resharePending: 0,
    reshareFailed: 0,
    reshareUndelivered: 0,
    opened: 0,
    read: 0,
    openRate: 0,
    readRate: 0,
    latestSentAt: null,
    latestOpenedAt: null,
    latestReadAt: null,
    ...overrides,
  };
}

async function statusChipFor(title: string): Promise<HTMLElement> {
  const row = (await screen.findByText(title)).closest('tr');
  if (!row) throw new Error(`No table row for ${title}`);
  // Article, then Status.
  return within(row).getAllByRole('cell')[1];
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('ArticleEmailEngagementPanel status chip', () => {
  it('says "not emailed" for an article published to the website only', async () => {
    getEmailEngagementSummary.mockResolvedValue([
      summary({ articleId: 'web-only', articleTitle: 'Website only article' }),
    ]);

    render(<ArticleEmailEngagementPanel />);

    const cell = await statusChipFor('Website only article');
    expect(within(cell).getByText('not emailed')).toBeDefined();
    expect(within(cell).queryByText('queued')).toBeNull();
  });

  it('still shows the campaign status when an email is genuinely queued', async () => {
    getEmailEngagementSummary.mockResolvedValue([
      summary({
        articleId: 'queued',
        articleTitle: 'Queued article',
        campaignId: 'campaign-1',
        campaignStatus: 'queued',
        intendedRecipientCount: 40,
        pending: 40,
      }),
    ]);

    render(<ArticleEmailEngagementPanel />);

    const cell = await statusChipFor('Queued article');
    expect(within(cell).getByText('queued')).toBeDefined();
  });

  it('says "emailed" when sends were tracked without a publish campaign', async () => {
    getEmailEngagementSummary.mockResolvedValue([
      summary({ articleId: 'reshared', articleTitle: 'Reshared article', sent: 12 }),
    ]);

    render(<ArticleEmailEngagementPanel />);

    const cell = await statusChipFor('Reshared article');
    expect(within(cell).getByText('emailed')).toBeDefined();
  });
});

describe('ArticleEmailEngagementPanel answers that come late', () => {
  const button = (name: string, nth = 0) => screen.getAllByRole('button', { name })[nth];

  it('shows the readers of the article opened last', async () => {
    const [first, second] = ['First', 'Second'].map((title) =>
      summary({ articleId: title.toLowerCase(), articleTitle: title }),
    );
    getEmailEngagementSummary.mockResolvedValue([first, second]);
    const slow = Promise.withResolvers<unknown>();
    getArticleEmailEngagement.mockImplementation(async (id: string) =>
      id === 'first' ? slow.promise : { summary: second, recipients: [] },
    );
    render(<ArticleEmailEngagementPanel />);
    await screen.findByText('First');
    fireEvent.click(button('View Recipients'));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    fireEvent.click(button('View Recipients', 1));
    await screen.findByRole('dialog', { name: 'Second' });
    await act(async () => slow.resolve({ summary: first, recipients: [] }));
    expect(screen.getByRole('dialog', { name: 'Second' })).toBeTruthy();
  });

  it('keeps the list that was asked for last, with or without deleted articles', async () => {
    const all = Promise.withResolvers<unknown>();
    getEmailEngagementSummary.mockImplementation(async (options: { includeDeleted: boolean }) =>
      options.includeDeleted
        ? all.promise
        : [summary({ articleId: 'kept', articleTitle: 'Kept article' })],
    );
    render(<ArticleEmailEngagementPanel />);
    await screen.findByText('Kept article');
    fireEvent.click(button('Show Deleted'));
    fireEvent.click(button('Hide Deleted'));
    await screen.findByText('Kept article');
    await act(async () =>
      all.resolve([summary({ articleId: 'gone', articleTitle: 'Deleted article' })]),
    );
    expect(screen.getByText('Kept article')).toBeTruthy();
    expect(screen.queryByText('Deleted article')).toBeNull();
  });
});
