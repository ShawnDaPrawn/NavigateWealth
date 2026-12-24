import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { renderWithQueryClient } from '@/test/utils';
import { MemoryRouter } from 'react-router';
import { HistoryPage } from '../HistoryPage';
import { TransactionsDocumentsPage } from '../TransactionsDocumentsPage';
import { ClientEsignHistoryPage } from '@/components/client/e-sign/ClientEsignHistoryPage';

vi.mock('@/components/auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'client', email: 'ari@example.test' } }),
}));
vi.mock('@/components/admin/modules/esign', async () => ({
  useClientEnvelopes: () => ({
    data: [
      {
        id: 'env1',
        title: 'Annual mandate',
        status: 'completed',
        created_at: '2025-02-10',
        totalSigners: 1,
      },
      { id: 'env2', title: 'Authority', status: 'sent', created_at: '2025-02-11', totalSigners: 1 },
    ],
  }),
  EnvelopeDetailsDialog: () => null,
  ...(await import('@/components/admin/modules/esign/components/EnvelopeManagementTableRow')),
}));
const documents = ['10', '2'].map((id) => ({
  id,
  userId: 'client',
  title: 'Statement ' + id,
  type: 'document',
  uploadDate: '2026-02-01',
  productCategory: 'Investment',
  status: 'available',
  packId: 'pack',
  packTitle: 'Annual statements',
  policyNumber: 'INV-' + id,
  fileSize: 1048576,
  fileName: 'summary-' + id + '.pdf',
}));

const get = vi.hoisted(() => vi.fn());
vi.mock('@/utils/api', () => ({ api: { get } }));

function openDocuments(page: React.ReactElement) {
  get.mockReset().mockResolvedValue({ documents: [...documents] });
  return renderWithQueryClient(<MemoryRouter>{page}</MemoryRouter>);
}

it('finds a policy number regardless of case and shows an empty state for a missing document', async () => {
  openDocuments(<HistoryPage />);
  expect(await screen.findByText('Statement 10')).toBeTruthy();
  const search = screen.getByPlaceholderText('Search documents...');
  fireEvent.change(search, { target: { value: 'inv-2' } });
  expect(screen.getByText('Statement 2')).toBeTruthy();
  expect(screen.queryByText('Statement 10')).toBeNull();
  fireEvent.change(search, { target: { value: 'other' } });
  expect(screen.getByText('No items found')).toBeTruthy();
});

it('loads files for the current client and expands a pack in numeric order', async () => {
  openDocuments(<TransactionsDocumentsPage />);
  const pack = await screen.findByText('Annual statements');
  expect(get).toHaveBeenCalledExactlyOnceWith('/documents/client');
  const contents = within(pack.closest('li')!);
  expect(contents.queryByText('Statement 10')).toBeNull();
  fireEvent.click(pack);
  expect(contents.getAllByText(/^Statement \d/).map((el) => el.textContent)).toEqual([
    'Statement 2',
    'Statement 10',
  ]);
});

it('filters the client envelope history and restores rows after clearing the search', () => {
  render(
    <MemoryRouter>
      <ClientEsignHistoryPage />
    </MemoryRouter>,
  );
  const input = screen.getByPlaceholderText('Search by title...');
  fireEvent.change(input, { target: { value: ' MANDATE ' } });
  expect(screen.getByText('Annual mandate')).toBeTruthy();
  expect(screen.queryByText('Authority')).toBeNull();
  fireEvent.change(input, { target: { value: 'missing' } });
  expect(screen.getByText('No envelopes match your filters')).toBeTruthy();
  fireEvent.click(screen.getAllByText('Clear filters')[0]);
  expect(screen.getByText('Authority')).toBeTruthy();
});
