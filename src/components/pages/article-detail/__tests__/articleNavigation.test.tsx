import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { createRef } from 'react';
import { RelatedArticles } from '../RelatedArticles';
import { TableOfContents } from '../TableOfContents';

afterEach(() => vi.unstubAllGlobals());

it('preserves existing anchors, assigns missing IDs and scrolls to subsections', async () => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  const ref = createRef<HTMLElement>();
  render(
    <>
      <article ref={ref}>
        <h2 id="intro">Introduction</h2>
        <h3>Methods</h3>
        <h4>Aside</h4>
      </article>
      <TableOfContents contentRef={ref} />
    </>,
  );
  const methods = await screen.findByRole('button', { name: 'Methods' });
  expect(document.getElementById('intro')?.textContent).toBe('Introduction');
  expect(screen.queryByRole('button', { name: 'Aside' })).toBeNull();
  const subsection = document.getElementById('toc-heading-1')!;
  subsection.scrollIntoView = vi.fn();
  fireEvent.click(methods);
  expect(subsection.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
});

it('excludes the current article before limiting links in the category', async () => {
  const data = ['current', 'next', 'last'].map((id) => ({ id, title: id, slug: id }));
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ data })),
  );
  render(
    <MemoryRouter>
      <RelatedArticles currentArticleId="current" categoryId="news" limit={1} />
    </MemoryRouter>,
  );
  expect((await screen.findByText('next')).closest('a')?.getAttribute('href')).toBe(
    '/resources/article/next',
  );
  expect(screen.queryByText('current')).toBeNull();
  expect(screen.queryByText('last')).toBeNull();
});

it('keeps the links of the present category when the one before answers last', async () => {
  const news = Promise.withResolvers<Response>();
  const links = (id: string) => Response.json({ data: [{ id, title: id, slug: id }] });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => (url.includes('category_id=news') ? news.promise : links('tax'))),
  );
  const { rerender } = render(<RelatedArticles currentArticleId="a" categoryId="news" />, {
    wrapper: MemoryRouter,
  });
  rerender(<RelatedArticles currentArticleId="b" categoryId="tax" />);
  await screen.findByText('tax');
  await act(async () => news.resolve(links('news')));
  expect(screen.getByText('tax')).toBeTruthy();
  expect(screen.queryByText('news')).toBeNull();
});
