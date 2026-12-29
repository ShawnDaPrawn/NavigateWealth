import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CareersManager } from '../components/CareersManager';
import { CategoriesManager } from '../CategoriesManager';
import { ArticleReshareDialog } from '../components/ArticleReshareDialog';
import { TemplatePickerDialog } from '../components/TemplatePickerDialog';
import { ImageUploader } from '../ImageUploader';
import { RichTextEditor } from '../RichTextEditor';
import { Pagination } from '../components/Pagination';
import { ActionMenu } from '../components/ActionMenu';
import { SearchInput } from '../components/SearchInput';
import { ArticleMetadata } from '../components/ArticleMetadata';
import { isArticle, isArticleStatus, ARTICLE_STATUS_LABELS } from '../types';
import { PublicationsAPI } from '../api';

vi.mock('../api', () => ({
  PublicationsAPI: {
    Categories: { getCategories: async () => [] },
    Templates: {
      getTemplates: vi.fn(async () => [
        { id: '1', name: 'Investment news', tags: ['Finance'], body: '<p>Latest news</p>' },
      ]),
    },
    Articles: {
      reshareArticle: vi.fn(async () => ({
        recipientCount: 1,
        recipients: [{ name: 'Maya', email: 'maya@example.test' }],
      })),
    },
  },
  NewsletterAPI: { getSubscribers: async () => ({ subscribers: [] }) },
}));
vi.mock('@/utils/supabase/client', () => ({
  createClient: () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: 'test' } } }) },
  }),
}));
afterEach(() => vi.unstubAllGlobals());
function workspace(content: ReactNode) {
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>{content}</QueryClientProvider>
    </MemoryRouter>,
  );
}

it('loads the careers list and adds a requirement to an unsaved job listing', async () => {
  const request = vi.fn(async () => new Response(JSON.stringify({ data: [] })));
  vi.stubGlobal('fetch', request);
  workspace(<CareersManager />);
  fireEvent.click(await screen.findByText('Add First Listing'));
  const requirement = screen.getAllByPlaceholderText('Type and press Enter')[0];
  fireEvent.change(requirement, { target: { value: 'Degree in finance' } });
  fireEvent.keyDown(requirement, { key: 'Enter' });
  expect(screen.getByText('Degree in finance')).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(1);
});

it('generates the category slug from the new name', async () => {
  workspace(<CategoriesManager />);
  fireEvent.click(await screen.findByText('New category'));
  fireEvent.change(screen.getByPlaceholderText('Market & Economic Insights'), {
    target: { value: 'Market News' },
  });
  expect(screen.getByDisplayValue('market-news')).toBeTruthy();
  expect(screen.getByText('Auto').hasAttribute('disabled')).toBe(true);
});

it('requires a fresh recipient preview after changing the audience', async () => {
  const article = { id: 'a', status: 'published', title: 'Review' };
  if (!isArticle(article)) throw new Error('Published article rejected');
  workspace(<ArticleReshareDialog article={article} open onOpenChange={vi.fn()} />);
  const send = screen.getByRole('button', { name: 'Reshare Article' });
  expect(send.hasAttribute('disabled')).toBe(true);
  fireEvent.click(screen.getByText('All active subscribers'));
  fireEvent.click(screen.getByText('Preview Recipients'));
  expect(await screen.findByText('maya@example.test')).toBeTruthy();
  expect(PublicationsAPI.Articles.reshareArticle).toHaveBeenCalledWith('a', {
    targetMode: 'all',
    recipientEmails: [],
    dryRun: true,
  });
  expect(send.hasAttribute('disabled')).toBe(false);
  fireEvent.click(screen.getByText('Selected subscribers'));
  expect(send.hasAttribute('disabled')).toBe(true);
  expect(screen.queryByText('maya@example.test')).toBeNull();
});

it('validates article states before offering an action and closes the menu on selection', () => {
  expect(isArticleStatus('in_review')).toBe(true);
  expect(isArticle({ id: 1, title: 'News', status: 'deleted' })).toBe(false);
  const action = vi.fn();
  render(<ActionMenu items={[{ label: ARTICLE_STATUS_LABELS.in_review, onClick: action }]} />);
  fireEvent.click(screen.getByRole('button'));
  fireEvent.click(screen.getByText('In review'));
  expect(action).toHaveBeenCalledOnce();
  expect(screen.queryByText('In review')).toBeNull();
});

it('passes the chosen template including the full article body', async () => {
  const select = vi.fn();
  workspace(<TemplatePickerDialog isOpen onSelect={select} onClose={vi.fn()} onSkip={vi.fn()} />);
  fireEvent.click(await screen.findByText('Investment news'));
  fireEvent.click(screen.getByText('Use Template'));
  expect(select).toHaveBeenCalledWith(
    expect.objectContaining({ id: '1', body: '<p>Latest news</p>' }),
  );
});

it('opens inline image insertion from the editor and prevents inserting a blank URL', async () => {
  workspace(<RichTextEditor label="Article Body" value="<p>Market watch</p>" onChange={vi.fn()} />);
  fireEvent.click(await screen.findByTitle('Insert Image'));
  expect(
    screen.getAllByRole('button', { name: 'Insert Image' }).at(-1)!.hasAttribute('disabled'),
  ).toBe(true);
  fireEvent.change(screen.getByPlaceholderText('https://example.com/image.jpg'), {
    target: { value: 'https://example.test/pic.jpg' },
  });
  expect(
    screen.getAllByRole('button', { name: 'Insert Image' }).at(-1)!.hasAttribute('disabled'),
  ).toBe(false);
  fireEvent.click(screen.getByText('Cancel'));
  expect(screen.queryByText('Image URL')).toBeNull();
});

it('accepts a cover image by URL without uploading', () => {
  const change = vi.fn();
  render(<ImageUploader label="Cover" value="" onChange={change} />);
  fireEvent.click(screen.getByText('Add URL'));
  fireEvent.change(screen.getByPlaceholderText('https://example.com/image.jpg'), {
    target: { value: 'https://example.test/cover.jpg' },
  });
  fireEvent.click(screen.getByText('Add'));
  expect(change).toHaveBeenCalledWith('https://example.test/cover.jpg');
});

it('debounces article search and lets the reader jump to the last page', async () => {
  const search = vi.fn(),
    page = vi.fn();
  render(
    <>
      <SearchInput value="" onChange={search} debounceMs={10} />
      <Pagination currentPage={1} totalPages={14} onPageChange={page} />
      <ArticleMetadata date="2026-02-01" readingTime={5} viewCount={0} />
    </>,
  );
  fireEvent.change(screen.getByPlaceholderText('Search...'), { target: { value: 'fund' } });
  await waitFor(() => expect(search).toHaveBeenCalledWith('fund'));
  fireEvent.click(screen.getByText('14'));
  expect(page).toHaveBeenCalledWith(14);
  expect(screen.getByText('5 min read')).toBeTruthy();
  expect(screen.queryByText(/views/)).toBeNull();
});
