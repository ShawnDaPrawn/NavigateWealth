import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TransactionsDocumentsPage } from '../TransactionsDocumentsPage';

const user = vi.hoisted(() => ({ id: 'client-1' }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ user }) }));
vi.mock('../../../utils/supabase/client', () => ({
  createClient: () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: 'client-session' } } }) },
  }),
}));

afterEach(() => {
  user.id = 'client-1';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function openVault() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TransactionsDocumentsPage />
    </QueryClientProvider>,
  );
}

it('opens Documents directly and uses the client session for the list and the selected pack file', async () => {
  const doc = {
    userId: 'client-1',
    uploadDate: '2026-12-10',
    productCategory: 'Investment Management',
    type: 'document',
    packId: 'pack-1',
    packTitle: 'Investment reports',
  };
  const documents = [
    { ...doc, id: 'a', title: 'Statement' },
    { ...doc, id: 'b', type: 'link', title: 'Portfolio', url: 'https://example.com' },
    { ...doc, id: 'c', packId: undefined, title: 'Tax certificate' },
  ];
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ documents }))
    .mockResolvedValueOnce(Response.json({ url: 'https://example.com/file' }));
  vi.stubGlobal('fetch', fetchMock);
  const tab = { opener: window, location: { replace: vi.fn() }, close: vi.fn() };
  const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
  openVault();
  expect(screen.getByRole('tab', { name: 'Documents' }).getAttribute('aria-selected')).toBe('true');
  const toggle = await screen.findByRole('button', { name: /Investment reports/, expanded: false });
  expect(toggle.tagName).toBe('BUTTON');
  expect(screen.getByRole('button', { name: 'Download Tax certificate' })).toBeTruthy();
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Open Portfolio' }));
  expect(open).toHaveBeenCalledWith('https://example.com', '_blank', 'noopener,noreferrer');
  fireEvent.click(screen.getByRole('button', { name: 'Download Statement' }));
  expect(open).toHaveBeenLastCalledWith('', '_blank');
  expect(tab.opener).toBeNull();
  await waitFor(() =>
    expect(tab.location.replace).toHaveBeenCalledWith('https://example.com/file'),
  );
  expect(fetchMock.mock.calls.map(([url]) => String(url).split('/documents/')[1])).toEqual([
    'client-1',
    'client-1/a/download',
  ]);
  for (const [, options] of fetchMock.mock.calls) {
    expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer client-session');
  }
});

it('distinguishes a failed request from a genuinely empty vault and allows a retry', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ error: 'Access denied' }, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ documents: [] })),
  );
  openVault();
  await screen.findByRole('alert');
  expect(screen.queryByText('No documents found')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('No documents found')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('finds a single file inside a pack by filename or category without another request', async () => {
  const pack = {
    type: 'document',
    packId: 'p',
    packTitle: 'Annual review',
    uploadDate: '2026-11-12',
  };
  const documents = [
    { ...pack, id: '1', title: 'Benefits', fileName: 'cover.pdf', productCategory: 'Life' },
    { ...pack, id: '2', title: 'Fees', fileName: 'costs.xlsx', productCategory: 'Investment' },
  ];
  const network = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ documents }));
  vi.stubGlobal('fetch', network);
  openVault();
  const search = await screen.findByRole('searchbox', { name: 'Search documents' });
  expect(screen.getByText('2 documents')).toBeTruthy();
  fireEvent.focus(search);
  fireEvent.change(search, { target: { value: ' COSTS.XL' } });
  expect(screen.getByText('1 of 2 documents')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Download Fees' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Download Benefits' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Life (1)' }));
  expect(screen.getByText('No matching documents')).toBeTruthy();
  fireEvent.change(search, { target: { value: '' } });
  expect(screen.getByRole('button', { name: 'Download Benefits' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'All (2)' }));
  expect(screen.getByRole('button', { name: /Annual review/, expanded: false })).toBeTruthy();
  expect(network).toHaveBeenCalledTimes(1);
});

it('clears the previous search and results when the signed-in client changes', async () => {
  const doc = {
    id: '1',
    type: 'document',
    title: 'Policy A',
    productCategory: 'Life',
    uploadDate: '2026-12-10',
  };
  vi.stubGlobal(
    'fetch',
    vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ documents: [doc] }))
      .mockResolvedValueOnce(Response.json({ documents: [{ ...doc, title: 'Policy B' }] })),
  );
  const client = new QueryClient();
  const vault = () => (
    <QueryClientProvider client={client}>
      <TransactionsDocumentsPage />
    </QueryClientProvider>
  );
  const page = render(vault());
  fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'Policy A' } });
  user.id = 'client-2';
  page.rerender(vault());
  expect(screen.queryByText('Policy A')).toBeNull();
  expect(await screen.findByText('Policy B')).toBeTruthy();
  expect(screen.getByRole<HTMLInputElement>('searchbox').value).toBe('');
});
