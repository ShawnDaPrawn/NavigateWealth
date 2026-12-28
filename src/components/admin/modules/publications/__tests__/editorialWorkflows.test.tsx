import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ArticlesListView } from '../ArticlesListView';
import { ContentCalendar } from '../components/ContentCalendar';
import { ReviewQueue } from '../components/ReviewQueue';
import type { Article } from '../types';

const api = vi.hoisted(() => ({
  publishArticle: vi.fn(),
  updateArticle: vi.fn(),
  deleteArticle: vi.fn(),
  getArticle: vi.fn(),
  createArticle: vi.fn(),
  reshareArticle: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
vi.mock('../api', () => ({ PublicationsAPI: { Articles: api } }));
vi.mock('../hooks/useNewsletterSubscribers', () => ({
  useNewsletterSubscribers: () => ({ filtered: [], isLoading: false }),
}));
vi.mock('../hooks', async () => ({
  ...(await import('../hooks/useArticleActions')),
  useArticles: () => ({ articles, refetch, ...loadState() }),
  useCategories: () => ({ categories }),
  useDeleteArticles: () => ({ mutate: remove }),
  useArchiveArticles: () => ({ mutate: archive }),
}));

const loadState = vi.fn();
const edit = vi.fn();
const refetch = vi.fn();
const archive = vi.fn();
const remove = vi.fn();
const dates = { created_at: '2026-12-17T12:00:00', updated_at: '2026-12-18T12:00:00' };
const categories = [
  { ...dates, id: 'tax', name: 'Tax', slug: 'tax', sort_order: 1, is_active: true },
];
function article(id: string, title: string, updates: Partial<Article>): Article {
  return {
    ...dates,
    id,
    title,
    slug: id,
    status: 'draft',
    excerpt: '',
    category_id: 'tax',
    type_id: 'guide',
    is_featured: false,
    ...updates,
  };
}

const rates = article('rates', 'Rate changes', {
  status: 'published',
  published_at: '2027-01-15T08:00:00',
  is_featured: true,
  view_count: 42,
  excerpt: 'New thresholds',
  last_edited_by: 'auto:regulatory_monitor',
});
const budget = article('budget', 'Budget preview', {
  status: 'scheduled',
  scheduled_for: '2027-01-15T12:00:00',
  category_id: '',
  subtitle: 'Rates and thresholds',
});
const yearEnd = article('year', 'Year end', {
  created_at: '2027-01-15T15:00:00',
  last_edited_by: 'auto:regulatory_monitor',
  view_count: 85,
});
const articles = [budget, rates, yearEnd];

afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const choose = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });

describe('Article list', () => {
  const list = <ArticlesListView onEditArticle={edit} onCreateNew={vi.fn()} />;
  const titles = () =>
    screen.getAllByText(/^(Rate changes|Budget preview|Year end)$/).map((el) => el.textContent);

  function openMenu(item: Article) {
    fireEvent.pointerDown(button('More actions for ' + item.title), {
      button: 0,
      ctrlKey: false,
      pointerType: 'mouse',
    });
  }

  it('shows a retryable error after loading and hides stale rows', () => {
    loadState.mockReturnValueOnce({ isLoading: true });
    const view = render(list);
    expect(screen.getByRole('status', { name: 'Loading articles...' })).toBeTruthy();
    loadState.mockReturnValueOnce({ error: 'Unavailable' });
    view.rerender(<ArticlesListView onEditArticle={edit} onCreateNew={vi.fn()} />);
    expect(screen.queryByText(rates.title)).toBeNull();
    click('Try again');
    expect(refetch).toHaveBeenCalledOnce();
  });

  it('matches subtitles and excerpts, then combines and clears filters individually', () => {
    render(list);
    choose(screen.getByLabelText('Search articles'), 'THRESHOLDS');
    expect(titles()).toEqual([rates.title, budget.title]);
    click(/^Featured ·/);
    expect(titles()).toEqual([rates.title]);
    click(/^Featured ·/);
    click('Clear search');
    click('Filters');
    const [status, category] = screen.getAllByRole('combobox');
    choose(category, 'tax');
    choose(status, 'draft');
    expect(titles()).toEqual([yearEnd.title]);
    expect(button('Filters · 2')).toBeTruthy();
    fireEvent.click(screen.getByText('draft', { selector: 'span' }).querySelector('button')!);
    expect(titles()).toEqual([rates.title, yearEnd.title]);
    fireEvent.click(
      screen.getByText('Tax', { selector: 'span:has(button)' }).querySelector('button')!,
    );
    expect(titles()).toHaveLength(3);
    click(/^Scheduled ·/);
    expect(titles()).toEqual([budget.title]);
    click('Clear all');
    expect(titles()).toHaveLength(3);
  });

  it('pins featured items when reversing title and numeric view ordering', () => {
    render(list);
    click('Title');
    expect(titles()).toEqual([rates.title, yearEnd.title, budget.title]);
    click(/^Sort: Title/);
    expect(titles()).toEqual([rates.title, budget.title, yearEnd.title]);
    click('Views');
    expect(titles()).toEqual([rates.title, yearEnd.title, budget.title]);
    click('Views');
    expect(titles()).toEqual([rates.title, budget.title, yearEnd.title]);
  });

  it('keeps selections across layouts and separates selection from editing', () => {
    render(list);
    const tick = () => screen.getByRole('checkbox', { name: `Select ${rates.title}` });
    expect(tick().getAttribute('aria-checked')).toBe('false');
    fireEvent.click(tick());
    click('Cards');
    expect(screen.getByText('1 selected')).toBeTruthy();
    expect(tick().getAttribute('aria-checked')).toBe('true');
    fireEvent.click(tick());
    expect(edit).not.toHaveBeenCalled();
    expect(screen.queryByText('1 selected')).toBeNull();
    fireEvent.click(screen.getByText(rates.excerpt));
    expect(edit).toHaveBeenCalledWith(rates);
    click('Table');
    // The table says by which column it is sorted, and which way.
    const modified = () => screen.getByRole('columnheader', { name: 'Modified' });
    expect(modified().getAttribute('aria-sort')).toBe('descending');
    click('Modified');
    expect(modified().getAttribute('aria-sort')).toBe('ascending');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all articles' }));
    fireEvent.click(screen.getByText('Deselect all'));
    expect(screen.queryByText('3 selected')).toBeNull();
    fireEvent.click(screen.getByText(budget.title));
    expect(edit).toHaveBeenLastCalledWith(budget);
  });

  it.each([
    ['Archive', rates, archive, /will be taken off the live site/],
    ['Delete', yearEnd, remove, /cannot be undone/],
  ] as const)('requires confirmation for %s', async (label, item, action, warning) => {
    render(list);
    openMenu(item);
    fireEvent.click(screen.getByRole('menuitem', { name: label }));
    expect(screen.getByText(warning)).toBeTruthy();
    expect(action).not.toHaveBeenCalled();
    click(label);
    await waitFor(() => expect(action).toHaveBeenCalledWith({ ids: [item.id], mode: 'single' }));
    expect(edit).not.toHaveBeenCalled();
  });

  it('creates an unfeatured draft copy and refreshes only after a successful retry', async () => {
    api.getArticle.mockRejectedValueOnce(new Error('Offline')).mockResolvedValue(rates);
    render(list);
    openMenu(rates);
    fireEvent.click(screen.getByText('Duplicate'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Offline'));
    expect(refetch).not.toHaveBeenCalled();
    openMenu(rates);
    fireEvent.click(screen.getByText('Duplicate'));
    await waitFor(() => expect(refetch).toHaveBeenCalledOnce());
    expect(api.getArticle).toHaveBeenCalledWith(rates.id);
    const [copy] = api.createArticle.mock.calls[0];
    expect(copy).toMatchObject({
      title: 'Rate changes (Copy)',
      status: 'draft',
      is_featured: false,
    });
    expect(copy).not.toHaveProperty('published_at');
    expect(copy).not.toHaveProperty('id');
  });

  it('opens the correct published article for resending without contacting subscribers', () => {
    render(list);
    openMenu(rates);
    fireEvent.click(screen.getByText('Resend by email'));
    expect(within(screen.getByRole('dialog')).getByText(rates.title)).toBeTruthy();
    expect(button('Reshare Article').disabled).toBe(true);
    click('Cancel');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.reshareArticle).not.toHaveBeenCalled();
  });
});

describe('Content calendar', () => {
  function calendar() {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 0, 4));
    const backlog = article('review', 'Review notes', { status: 'in_review' });
    const props = { articles: [...articles, backlog], categories, onEditArticle: edit };
    render(<ContentCalendar {...props} onCreateNew={vi.fn()} />);
  }

  it('groups by published, scheduled and creation date and exposes the overflow article for editing', () => {
    calendar();
    expect(screen.getByText('3 articles this month · 1 scheduled')).toBeTruthy();
    expect(screen.queryByText(yearEnd.title)).toBeNull();
    fireEvent.click(screen.getByText('+1'));
    expect(screen.getByRole('heading', { name: /3 articles$/ })).toBeTruthy();
    expect(screen.getByText('42')).toBeTruthy();
    expect(screen.getAllByText('Tax')).toHaveLength(2);
    const heading = screen.getByRole('heading', { name: yearEnd.title });
    fireEvent.click(heading.closest('div:has(> button)')!.querySelector('button')!);
    expect(edit).toHaveBeenCalledWith(yearEnd);
    click('Close');
    expect(screen.queryByText(yearEnd.title)).toBeNull();
    fireEvent.click(screen.getByText(budget.title));
    click('18');
    expect(screen.queryByText('Close')).toBeNull();
  });

  it('resets details and recalculates counts across the year boundary and on Today', () => {
    calendar();
    const previous = screen.getByRole('button', { name: 'Previous month' });
    const next = screen.getByRole('button', { name: 'Next month' });
    fireEvent.click(previous);
    expect(screen.getByText('December 2026')).toBeTruthy();
    expect(screen.getByText('Total').previousElementSibling?.textContent).toBe('1');
    fireEvent.click(screen.getByText('Review notes'));
    expect(screen.getByRole('heading', { name: /1 article$/ })).toBeTruthy();
    fireEvent.click(next);
    expect(screen.queryByText('Close')).toBeNull();
    expect(screen.getByText('January 2027')).toBeTruthy();
    fireEvent.click(next);
    expect(screen.getByText('February 2027')).toBeTruthy();
    fireEvent.click(previous);
    fireEvent.click(previous);
    click('Today');
    expect(screen.getByText('January 2027')).toBeTruthy();
  });
});

describe('Automated article review', () => {
  function review() {
    const second = article('news', 'News summary', {
      last_edited_by: 'auto:news_commentary',
      hero_image_url: '/news.png',
    });
    const props = { articles: [...articles, second], categories, onEditArticle: edit };
    render(<ReviewQueue {...props} onRefresh={refetch} />);
  }
  const selectAll = () => fireEvent.click(screen.getAllByRole('checkbox')[0]);

  it('clears selection after filtering and edits only the matching pipeline', () => {
    review();
    expect(screen.queryByText(budget.title)).toBeNull();
    selectAll();
    expect(screen.getByText('2 selected')).toBeTruthy();
    const [pipeline, status] = screen.getAllByRole('combobox');
    choose(pipeline, 'auto:regulatory_monitor');
    expect(screen.queryByText('2 selected')).toBeNull();
    expect(screen.queryByText('News summary')).toBeNull();
    choose(status, 'published');
    fireEvent.click(screen.getByTitle('Review & Edit'));
    expect(edit).toHaveBeenCalledWith(rates);
    choose(status, 'scheduled');
    expect(screen.getByText('No articles match the selected filters')).toBeTruthy();
  });

  it('continues through a failed publication, without notifying subscribers', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    api.publishArticle.mockRejectedValueOnce(new Error('Unavailable'));
    review();
    selectAll();
    click('Publish');
    expect(button('Delete').disabled).toBe(true);
    await waitFor(() => expect(refetch).toHaveBeenCalledOnce());
    expect(api.publishArticle.mock.calls).toEqual([
      ['year', { notify_subscribers: false }],
      ['news', { notify_subscribers: false }],
    ]);
    expect(toast.error).toHaveBeenCalledWith('1 article failed to publish');
    expect(toast.success).toHaveBeenCalledWith('1 article published');
    expect(screen.queryByText('2 selected')).toBeNull();
  });

  it('moves just the retained draft to review and limits deletion to the new selection', async () => {
    review();
    selectAll();
    fireEvent.click(screen.getAllByRole('checkbox')[2]);
    click('Move to Review');
    await waitFor(() => expect(refetch).toHaveBeenCalledOnce());
    expect(api.updateArticle).toHaveBeenCalledWith({ id: 'year', status: 'in_review' });
    fireEvent.click(screen.getAllByRole('checkbox')[2]);
    click('Delete');
    await waitFor(() => expect(refetch).toHaveBeenCalledTimes(2));
    expect(api.deleteArticle.mock.calls).toEqual([['news']]);
  });
});
