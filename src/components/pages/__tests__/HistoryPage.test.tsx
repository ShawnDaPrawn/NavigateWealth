import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { HistoryPage } from '../HistoryPage';

const user = vi.hoisted(() => ({ id: 'client-1' }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ user }) }));
vi.mock('../../../utils/supabase/client', () => ({
  createClient: () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: 'client-session' } } }) },
  }),
}));

const file = {
  id: 'doc-1',
  title: 'Quarterly report',
  fileSize: 1048576,
  type: 'document',
  status: 'new',
  uploadDate: '2026-12-10',
  productCategory: 'Investment Management',
};
function history(client: QueryClient) {
  return (
    <QueryClientProvider client={client}>
      <HistoryPage />
    </QueryClientProvider>
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  user.id = 'client-1';
});

it('uses the session for document history, favourite and viewed changes and downloads', async () => {
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ documents: [file] }))
    .mockResolvedValueOnce(Response.json({ success: true }))
    .mockResolvedValueOnce(Response.json({ url: 'https://example.test/download' }))
    .mockResolvedValueOnce(Response.json({ success: true }));
  vi.stubGlobal('fetch', fetchMock);
  const tab = { location: { replace: vi.fn() }, close: vi.fn() };
  vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
  render(history(new QueryClient()));
  await screen.findByText(file.title);
  expect(screen.getByText('1.00 MB')).toBeTruthy();
  const star = screen.getByRole('button', { name: 'Favourite Quarterly report' });
  fireEvent.click(star);
  await waitFor(() => expect(star.getAttribute('aria-pressed')).toBe('true'));
  fireEvent.click(screen.getByRole('button', { name: 'Download' }));
  await waitFor(() => expect(screen.getAllByText('New')).toHaveLength(1));
  expect(tab.location.replace).toHaveBeenCalledWith('https://example.test/download');
  expect(
    fetchMock.mock.calls.map(([url, init]) => [
      init?.method,
      String(url).split('/documents/')[1],
      init?.body,
    ]),
  ).toEqual([
    ['GET', 'client-1', undefined],
    ['PATCH', 'client-1/doc-1', JSON.stringify({ isFavourite: true })],
    ['GET', 'client-1/doc-1/download', undefined],
    ['PATCH', 'client-1/doc-1', JSON.stringify({ status: 'viewed' })],
  ]);
  for (const [, init] of fetchMock.mock.calls)
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer client-session');
});

it('removes the previous client’s history immediately even when the new load fails', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ documents: [file] }))
      .mockResolvedValueOnce(Response.json({ error: 'Denied' }, { status: 403 })),
  );
  const client = new QueryClient();
  const page = render(history(client));
  await screen.findByText(file.title);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Quarterly' } });
  user.id = 'client-2';
  page.rerender(history(client));
  expect(screen.queryByText(file.title)).toBeNull();
  expect(screen.queryByDisplayValue('Quarterly')).toBeNull();
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.queryByText('No documents yet')).toBeNull();
});

it('uses the filed categories, including uncategorised documents, and clears the filter', async () => {
  // Radix scrolls the focused option into view. jsdom has no layout.
  const scroll = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = vi.fn();
  try {
    const documents = [
      file,
      { ...file, id: 'b', title: 'Other report', productCategory: 'Investment Management' },
      { ...file, id: 'c', title: 'Letter', productCategory: '' },
      { ...file, id: 'd', title: 'Schedule', productCategory: 'Employee Benefits' },
    ];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ documents })));
    render(history(new QueryClient()));
    await screen.findByText(file.title);
    const category = screen.getByRole('combobox', { name: 'Category' });
    fireEvent.keyDown(category, { key: 'Enter' });
    expect(screen.getByRole('option', { name: 'Employee Benefits' })).toBeTruthy();
    fireEvent.click(screen.getByRole('option', { name: 'Investment Management' }));
    expect(screen.getByText('Showing 2 of 4 items')).toBeTruthy();
    expect(screen.queryByText('Letter')).toBeNull();
    fireEvent.keyDown(category, { key: 'Enter' });
    fireEvent.click(screen.getByRole('option', { name: 'General' }));
    expect(screen.getByText('Showing 1 of 4 items')).toBeTruthy();
    expect(screen.getByText('Letter')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear Filters' }));
    expect(screen.getByText('Showing 4 of 4 items')).toBeTruthy();
  } finally {
    Element.prototype.scrollIntoView = scroll;
  }
});
