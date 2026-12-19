import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { TransactionsDocumentsPage } from '../TransactionsDocumentsPage';

// The page laid out as Home: figures, the list in a card, and a rail.
const user = vi.hoisted(() => ({ id: 'client-1' }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ user }) }));
vi.mock('../../admin/modules/esign', () => ({ useClientEnvelopes: () => ({ data: [] }) }));
vi.mock('../../../utils/supabase/client', () => ({
  createClient: () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: 'client-session' } } }) },
  }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const doc = (id: string, title: string, uploadDate: string, extra = {}) => ({
  id,
  type: 'document',
  title,
  productCategory: 'Life',
  uploadDate,
  ...extra,
});

function openVault(documents: unknown[]) {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(Response.json({ documents })));
  return render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <TransactionsDocumentsPage />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

it('heads the page with the figures across the documents', async () => {
  openVault([
    doc('a', 'Schedule', '2026-12-10', { status: 'new' }),
    doc('b', 'Record of advice', '2026-11-03', { status: 'viewed' }),
  ]);
  const hero = await screen.findByRole('region', { name: 'Across your documents' });
  const figures = within(hero)
    .getAllByRole('term')
    .map((term) => `${term.textContent}: ${term.nextElementSibling?.textContent}`);
  expect(figures).toEqual([
    'Documents: 2',
    'Not opened yet: 1',
    'To sign: 0',
    'Latest: 10 Dec 2026',
  ]);
});

it('keeps the starred documents in the rail, beside the list and its filters', async () => {
  openVault([
    doc('a', 'Schedule', '2026-12-10'),
    doc('b', 'Record of advice', '2026-11-03', { isFavourite: true }),
  ]);
  const rail = await screen.findByRole('complementary');
  const starred = within(rail).getByRole('list', { name: 'Starred documents' });
  expect(within(starred).getByRole('button').textContent).toContain('Record of advice');
  const list = screen.getByRole('region', { name: 'Your documents' });
  expect(within(list).getByRole('searchbox', { name: 'Search documents' })).toBeTruthy();
  expect(within(list).getByRole('combobox', { name: 'Category' })).toBeTruthy();
  expect(within(list).getByRole('combobox', { name: 'Date range' })).toBeTruthy();
});

it('shows no figures and no rail while there is nothing to show in them', async () => {
  openVault([]);
  expect(await screen.findByText('No documents found')).toBeTruthy();
  expect(screen.queryByRole('region', { name: 'Across your documents' })).toBeNull();
  expect(screen.queryByRole('complementary')).toBeNull();
});
