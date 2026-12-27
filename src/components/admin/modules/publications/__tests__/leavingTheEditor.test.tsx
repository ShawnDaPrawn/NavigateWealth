/**
 * Leaving an article with unsaved edits. A live article is not saved by itself, so every
 * way out asks first. Switching between the editor's own views is not a way out.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';
import { BreadcrumbContext, type Crumb } from '../../../layout/page';
import { PublicationsModule } from '../PublicationsModule';

const { api, live } = vi.hoisted(() => ({
  api: { updateArticle: vi.fn() },
  live: {
    id: 'a-1',
    title: 'Gap cover explained',
    slug: 'gap-cover-explained',
    status: 'published',
    excerpt: 'What it pays for',
    body: '<p>Gap cover pays the shortfall on specialist fees in hospital.</p>',
    category_id: 'news',
    type_id: 'learn',
    updated_at: '2026-01-02T08:00:00.000Z',
  },
}));
vi.mock('../api', () => ({ PublicationsAPI: { Articles: api } }));
vi.mock('../hooks', async () => {
  const loaded = { isLoading: false, isRefreshing: false, error: null, refetch: () => undefined };
  return {
    ...(await import('../hooks/useArticleForm')),
    ...(await import('../hooks/useArticleActions')),
    usePublicationsInit: () => ({ ...loaded, isInitialized: true, checkInitialization: () => {} }),
    useArticles: () => ({ ...loaded, articles: [live] }),
    useCategories: () => ({ ...loaded, categories: [{ id: 'news', name: 'News' }] }),
    useTypes: () => ({ types: [{ id: 'learn', name: 'Insights & Education' }] }),
  };
});
vi.mock('../../personnel', () => ({
  useCurrentUserPermissions: () => ({ canDo: () => true }),
}));
vi.mock('../RichTextEditor', () => ({ RichTextEditor: () => null }));
vi.mock('../ImageUploader', () => ({
  ImageUploader: (props: { label: string; onChange: (url: string) => void }) => (
    <button onClick={() => props.onChange('/small.jpg')}>{props.label}</button>
  ),
}));
vi.mock('../ArticlesListView', () => ({ ArticlesListView: () => <p>The list</p> }));
vi.mock('../components/VersionHistory', () => ({ VersionHistory: () => <h1>History</h1> }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const LIST = '/admin?module=publications&tab=articles';
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const question = () => screen.queryByRole('alertdialog');
let trail: Crumb[] = [];

function open(article: string) {
  const router = createMemoryRouter([{ path: '/admin', element: <PublicationsModule /> }], {
    initialEntries: [LIST, `${LIST}&article=${article}`],
    initialIndex: 1,
  });
  render(
    <BreadcrumbContext.Provider value={{ trail: [], setTrail: (next) => void (trail = next) }}>
      <RouterProvider router={router} />
    </BreadcrumbContext.Provider>,
  );
  return router;
}
function edit() {
  const router = open(live.id);
  const subtitle = screen.getByPlaceholderText(/Optional subtitle/);
  fireEvent.change(subtitle, { target: { value: 'Half a sent' } });
  return router;
}
const settle = (action: () => unknown) => act(async () => void action());

type Router = ReturnType<typeof open>;
const exits: Array<[string, (router: Router) => unknown]> = [
  ['the breadcrumb', () => trail[0].onClick?.()],
  ['"Back to articles"', () => click('Back to articles')],
  ['the sidebar', (router) => router.navigate('/admin?module=clients', { replace: true })],
  ["the browser's Back button", (router) => router.navigate(-1)],
];

beforeEach(() => {
  vi.clearAllMocks();
  live.status = 'published';
  api.updateArticle.mockImplementation(async () => ({ ...live }));
});

it.each(exits)('%s asks before it drops edits to a live article', async (_exit, leave) => {
  const router = edit();
  await settle(() => leave(router));
  expect(question()?.textContent).toContain('not on the website yet');
  click('Stay on Page');
  expect(screen.getByDisplayValue('Half a sent')).toBeDefined();

  await settle(() => leave(router));
  await settle(() => click('Discard Changes'));
  expect(screen.queryByDisplayValue('Half a sent')).toBeNull();
  expect(router.state.location.search).not.toContain('article=');
  expect(api.updateArticle).not.toHaveBeenCalled();
});

it('has the browser warn before a reload or a closed tab', () => {
  edit();
  const unload = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(true);
});

it('does not ask when switching between the views of the editor, but still guards them', async () => {
  const router = edit();
  await settle(() => fireEvent.mouseDown(screen.getByRole('tab', { name: 'SEO & meta' })));
  expect(router.state.location.search).toContain('editorTab=seo');
  await settle(() => click('History'));
  expect(screen.getByRole('heading', { name: 'History' })).toBeDefined();
  expect(question()).toBeNull();

  await settle(() => router.navigate(-1));
  expect(question()).not.toBeNull();
});

it('saves and leaves in one step, and stays when the save fails', async () => {
  api.updateArticle.mockRejectedValueOnce(new Error('The server is busy'));
  const router = edit();
  await settle(() => router.navigate(-1));
  await settle(() => click('Save & Leave'));
  expect(screen.getAllByText('The server is busy')).not.toHaveLength(0);
  expect(screen.getByDisplayValue('Half a sent')).toBeDefined();

  await settle(() => router.navigate(-1));
  await settle(() => click('Save & Leave'));
  const saved = expect.objectContaining({ subtitle: 'Half a sent' });
  expect(api.updateArticle).toHaveBeenLastCalledWith(saved);
  expect(router.state.location.search).not.toContain('article=');
});

it('does not ask when there is nothing to lose', async () => {
  live.status = 'draft';
  const router = edit();
  await settle(() => click('Save draft'));
  expect(screen.getByText('The list')).toBeDefined();
  expect(question()).toBeNull();

  // A new article picks its own type, which is not something the author typed.
  await settle(() => router.navigate(`${LIST}&article=new`));
  expect(screen.getByRole('heading', { name: 'New article' })).toBeDefined();
  await settle(() => router.navigate(-1));
  expect(question()).toBeNull();
  expect(screen.getByText('The list')).toBeDefined();
});

const type = (field: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(field), { target: { value } });
const firstEdits: Array<[string, () => unknown]> = [
  ['a thumbnail', () => click('Thumbnail Image')],
  ['an author', () => type(/Author Name/, 'A guest writer')],
  ['a title for search engines', () => type(/SEO Title/, 'Gap cover in South Africa')],
];

it.each(firstEdits)('asks before it drops a new article with only %s', async (what, put) => {
  open('new');
  if (what.includes('search')) {
    await settle(() => fireEvent.mouseDown(screen.getByRole('tab', { name: 'SEO & meta' })));
  }
  await settle(put);
  await settle(() => click('Back to articles'));
  expect(question()?.textContent).toContain('not saved');
});
