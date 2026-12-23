import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { TransactionsDocumentsPage } from '../TransactionsDocumentsPage';

const user = vi.hoisted(() => ({ id: 'client-1' }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ user }) }));
const envelopes = vi.hoisted(() => ({
  list: [] as unknown[],
  isPending: false,
  isError: false,
  refetch: vi.fn(),
}));
vi.mock('../../admin/modules/esign', () => ({
  useClientEnvelopes: () => ({ ...envelopes, data: envelopes.list }),
}));
vi.mock('../../../utils/supabase/client', () => ({
  createClient: () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: 'client-session' } } }) },
  }),
}));

afterEach(() => {
  user.id = 'client-1';
  envelopes.list = [];
  envelopes.isPending = false;
  envelopes.isError = false;
  envelopes.refetch.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function openVault() {
  return render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <TransactionsDocumentsPage />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

it('links to signature history and document history, which the phone tab bar has no tab for', () => {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(Response.json({ documents: [] })));
  openVault();
  const more = screen.getByRole('navigation', { name: 'More documents' });
  const links = within(more).getAllByRole('link');
  expect(links.map((l) => [l.textContent, l.getAttribute('href')])).toEqual([
    ['Signature history', '/e-signatures'],
    ['Document history', '/history'],
  ]);
});

it('opens on the documents, with no empty Transactions tab, and uses the client session for the list and the selected pack file', async () => {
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
  expect(screen.getByRole('heading', { level: 1, name: 'Documents' })).toBeTruthy();
  expect(screen.queryByRole('tab')).toBeNull();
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

it('filters like Document History: search, category and date range, and clears them', async () => {
  // Radix scrolls the focused option into view. jsdom has no layout.
  const scroll = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = vi.fn();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-17T12:00:00Z') });
  try {
    const pack = {
      type: 'document',
      packId: 'p',
      packTitle: 'Annual review',
      uploadDate: '2026-12-12',
    };
    const documents = [
      { ...pack, id: '1', title: 'Benefits', fileName: 'cover.pdf', productCategory: 'Life' },
      { ...pack, id: '2', title: 'Fees', fileName: 'costs.xlsx', productCategory: 'Investment' },
      {
        id: '3',
        type: 'document',
        title: 'Old schedule',
        productCategory: '',
        uploadDate: '2025-01-10',
      },
    ];
    const network = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ documents }));
    vi.stubGlobal('fetch', network);
    openVault();
    const search = await screen.findByRole('searchbox', { name: 'Search documents' });
    expect(screen.getByText('Showing 3 of 3 items')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Clear Filters' })).toBeNull();

    fireEvent.change(search, { target: { value: ' COSTS.XL' } });
    expect(screen.getByText('Showing 1 of 3 items')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download Fees' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Download Benefits' })).toBeNull();
    fireEvent.change(search, { target: { value: '' } });

    const category = screen.getByRole('combobox', { name: 'Category' });
    fireEvent.keyDown(category, { key: 'Enter' });
    expect(screen.getByRole('option', { name: 'All Categories' })).toBeTruthy();
    fireEvent.click(screen.getByRole('option', { name: 'General' }));
    expect(screen.getByText('Showing 1 of 3 items')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download Old schedule' })).toBeTruthy();

    const range = screen.getByRole('combobox', { name: 'Date range' });
    fireEvent.keyDown(range, { key: 'Enter' });
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'All Time',
      'Last 7 Days',
      'Last 30 Days',
      'Last 3 Months',
      'Last Year',
    ]);
    fireEvent.click(screen.getByRole('option', { name: 'Last 30 Days' }));
    expect(screen.getByText('Showing 0 of 3 items')).toBeTruthy();
    expect(screen.getByText('No matching documents')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Clear Filters' }));
    expect(screen.getByText('Showing 3 of 3 items')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Annual review/, expanded: false })).toBeTruthy();
    expect(network).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
    Element.prototype.scrollIntoView = scroll;
  }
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
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <TransactionsDocumentsPage />
      </QueryClientProvider>
    </MemoryRouter>
  );
  const page = render(vault());
  fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'Policy A' } });
  user.id = 'client-2';
  page.rerender(vault());
  expect(screen.queryByText('Policy A')).toBeNull();
  const list = await screen.findByRole('region', { name: 'Your documents' });
  expect(await within(list).findByText('Policy B')).toBeTruthy();
  expect(screen.getByRole<HTMLInputElement>('searchbox').value).toBe('');
});

it('lists only the signatures waiting on this client, with where to sign', async () => {
  envelopes.list = [
    {
      id: 'env-1',
      title: 'Debit order form',
      status: 'sent',
      created_at: '2026-12-07T08:00:00Z',
      sent_at: '2026-12-14T08:00:00Z',
      signers: [{ client_id: 'client-1', status: 'pending', access_token: 'tok' }],
    },
    {
      id: 'env-2',
      title: 'Already signed',
      status: 'partially_signed',
      signers: [{ client_id: 'client-1', status: 'signed' }],
    },
  ];
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(Response.json({ documents: [] })));
  openVault();
  const card = screen.getByRole('region', { name: /Waiting for you/ });
  expect(card.textContent).toContain('Debit order form');
  expect(card.textContent).toContain('Sent 14 Dec 2026');
  expect(card.textContent).not.toContain('Already signed');
  expect(screen.getByRole('link', { name: 'Review and sign' }).getAttribute('href')).toBe(
    '/sign?token=tok',
  );
});

it('shows no Waiting card when nothing needs signing', async () => {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(Response.json({ documents: [] })));
  openVault();
  expect(await screen.findByText('No documents found')).toBeTruthy();
  expect(screen.queryByText('Waiting for you')).toBeNull();
});

it('stars a document and marks a new one viewed once opened', async () => {
  const base = { type: 'document', uploadDate: '2026-12-10', productCategory: 'Tax' };
  const documents = [
    { ...base, id: 'cert', title: 'Tax certificate', status: 'new', policyNumber: 'AG-1' },
    { ...base, id: 'sched', title: 'Schedule', productCategory: 'Life' },
  ];
  const calls: { url: string; method: string; body?: string }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input).split('/documents/')[1];
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body as string | undefined });
      if (url === 'client-1') return Response.json({ documents });
      if (url.endsWith('/download')) return Response.json({ url: 'https://example.com/f' });
      return Response.json({ success: true });
    }),
  );
  const tab = { opener: window, location: { replace: vi.fn() }, close: vi.fn() };
  vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
  openVault();
  expect(await screen.findByText('New')).toBeTruthy();
  expect(screen.getByText('AG-1')).toBeTruthy();
  const star = screen.getByRole('button', { name: 'Favourite Schedule' });
  expect(star.getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(star);
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Favourite Schedule' }).getAttribute('aria-pressed'),
    ).toBe('true'),
  );
  expect(calls).toContainEqual({
    url: 'client-1/sched',
    method: 'PATCH',
    body: JSON.stringify({ isFavourite: true }),
  });
  fireEvent.click(screen.getByRole('button', { name: 'Download Tax certificate' }));
  await waitFor(() =>
    expect(calls).toContainEqual({
      url: 'client-1/cert',
      method: 'PATCH',
      body: JSON.stringify({ status: 'viewed' }),
    }),
  );
  await waitFor(() => expect(screen.queryByText('New')).toBeNull());
});

it('gives every button on a document row a 44px tap target', async () => {
  // The root font is 14px, so size-11 drew these at 38.5px in the browser.
  const documents = [
    {
      id: 'a',
      type: 'document',
      title: 'Schedule',
      productCategory: 'Life',
      uploadDate: '2026-12-10',
    },
  ];
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(Response.json({ documents })));
  openVault();
  for (const name of ['Favourite Schedule', 'Download Schedule']) {
    const button = await screen.findByRole('button', { name });
    expect(button.className, name).toContain('size-[44px]');
  }
});

it('keeps the phone layout until the five columns fit', async () => {
  // At 640px (sm) the fixed columns took about 515px of a 556px row, so the
  // name collapsed and Download was clipped. The table starts at lg.
  const documents = [
    {
      id: 'a',
      type: 'document',
      title: 'Schedule',
      productCategory: 'Life',
      uploadDate: '2026-12-10',
    },
  ];
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(Response.json({ documents })));
  const { container } = openVault();
  await screen.findByRole('button', { name: 'Download Schedule' });
  const table = container.querySelector('[class*="grid-cols-[minmax(0,1fr)_9rem"]');
  expect(table).not.toBeNull();
  for (const el of table!.closest('[data-document-rows]')!.querySelectorAll('[class]')) {
    expect(el.className.toString(), el.textContent ?? '').not.toMatch(
      /\bsm:(grid|block|hidden|pl-10|items-center|gap-4)\b/,
    );
  }
  expect(table!.className).toContain('lg:grid-cols-[minmax(0,1fr)_9rem_10rem_7.5rem_auto]');
});

it.each(['pending', 'failed'])(
  'never reports zero signatures when the check is %s',
  async (status) => {
    envelopes.isPending = status === 'pending';
    envelopes.isError = !envelopes.isPending;
    const documents = [
      {
        id: 'cert',
        title: 'Certificate',
        type: 'document',
        uploadDate: '2026-12-10',
        productCategory: 'Tax',
        status: 'new',
      },
    ];
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(Response.json({ documents })));
    openVault();
    expect(await screen.findByText('Awaiting confirmation')).toBeTruthy();
    expect(screen.queryByText('Nothing waiting for you')).toBeNull();
    if (envelopes.isError) {
      fireEvent.click(screen.getByRole('button', { name: 'Retry signature check' }));
      expect(envelopes.refetch).toHaveBeenCalledTimes(1);
    } else expect(screen.getByText(/Checking signature requests/)).toBeTruthy();
  },
);

it('uses the invitation timestamp and never labels a draft date as sent', async () => {
  envelopes.list = [
    {
      id: 'a',
      title: 'Request A',
      status: 'sent',
      created_at: '2026-12-01T12:00:00Z',
      signers: [{ client_id: 'client-1', invite_sent_at: '2026-12-08T12:00:00Z' }],
    },
    {
      id: 'b',
      title: 'Request B',
      status: 'sent',
      created_at: '2026-12-02T12:00:00Z',
      signers: [{ client_id: 'client-1' }],
    },
  ];
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(Response.json({ documents: [] })));
  openVault();
  await screen.findByText('No documents found');
  const content = screen.getByRole('region', { name: /Waiting for you/ }).textContent;
  expect(content).toContain('Sent 08 Dec 2026');
  expect(content?.match(/Sent /g)).toHaveLength(1);
});
