/**
 * The client's own signature page: what waits for them can be signed from it,
 * what they signed can be downloaded, and nothing on it asks the server for
 * something only the practice may have.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { renderWithQueryClient } from '@/test/utils';

const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/utils/api/client', async (original) => ({
  ...(await original<typeof import('@/utils/api/client')>()),
  api,
}));
vi.mock('@/components/auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'client-1', email: 'thandi@example.test' } }),
}));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

import { ClientEsignHistoryPage } from '../ClientEsignHistoryPage';

const LIST = '/esign/clients/client-1/envelopes';
const envelope = (id: string, title: string, status: string, token?: string) => ({
  id,
  title,
  status,
  client_id: 'client-1',
  created_at: '2026-12-01T08:00:00Z',
  sent_at: '2026-12-03T08:00:00Z',
  signers: [
    { id: `${id}-me`, name: 'Thandi Mokoena', status: 'sent', access_token: token },
    { id: `${id}-other`, name: 'Sipho Mokoena', status: 'signed' },
  ],
});

let answers: Record<string, () => unknown>;
beforeEach(() => {
  answers = {
    [LIST]: () => ({
      envelopes: [
        envelope('mandate', 'Investment mandate', 'partially_signed', 'to/sign'),
        envelope('waits', 'Spouse signs first', 'sent'),
        envelope('done', 'Record of advice v1.2', 'completed', 'my-copy'),
        envelope('draft', 'Not sent yet', 'draft'),
      ],
    }),
  };
  api.get.mockReset().mockImplementation(async (path: string) => answers[path]());
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function open() {
  renderWithQueryClient(
    <MemoryRouter>
      <ClientEsignHistoryPage />
    </MemoryRouter>,
  );
  return screen.findByRole('region', { name: /Waiting for you/ });
}
const rowOf = (title: string) =>
  within(
    screen
      .getAllByText(title)
      .find((el) => el.closest('tr'))!
      .closest('tr')!,
  );

it('puts what waits for the client first, with where to sign it', async () => {
  const waiting = within(await open());
  expect(waiting.getAllByRole('listitem')).toHaveLength(1);
  expect(waiting.getByText('Investment mandate')).toBeTruthy();
  expect(waiting.getByText('Sent 03 Dec 2026')).toBeTruthy();
  expect(waiting.getByRole('link', { name: 'Review and sign' }).getAttribute('href')).toBe(
    '/sign?token=to%2Fsign',
  );
});

it('lists what was sent, and never a draft of the practice', async () => {
  await open();
  expect(screen.getByText('Showing 3 of 3 documents')).toBeTruthy();
  expect(screen.queryByText('Not sent yet')).toBeNull();
  fireEvent.change(screen.getByPlaceholderText('Search by title...'), { target: { value: 'v1' } });
  expect(screen.getByText('Showing 1 of 3 documents')).toBeTruthy();
});

it('says that the documents could not be loaded, in words for a client', async () => {
  answers[LIST] = () => {
    throw new Error('relation "envelopes" timed out');
  };
  renderWithQueryClient(
    <MemoryRouter>
      <ClientEsignHistoryPage />
    </MemoryRouter>,
  );
  expect(await screen.findByText('Your documents could not be loaded')).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/envelope/i);
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
});

it('saves the signed copy as a PDF, from the row and from the details', async () => {
  answers['/esign/signer/download/my-copy'] = () => {
    const file = new Response(null);
    return Object.assign(file, { blob: async () => new Blob(['%PDF-']) });
  };
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x' }));
  URL.revokeObjectURL = vi.fn();
  const saved: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push(this.download);
  });

  await open();
  expect(rowOf('Spouse signs first').queryByRole('button', { name: /Download/ })).toBeNull();
  const row = rowOf('Record of advice v1.2');
  fireEvent.click(row.getByRole('button', { name: /Download signed copy/ }));
  await waitFor(() => expect(saved).toEqual(['Record of advice v1.2.pdf']));

  fireEvent.click(row.getByRole('button', { name: /View details/ }));
  const details = within(await screen.findByRole('dialog'));
  fireEvent.click(details.getByRole('button', { name: 'Download PDF' }));
  await waitFor(() => expect(saved).toHaveLength(2));
  expect(api.get.mock.calls.map(([path]) => path)).toEqual([
    LIST,
    '/esign/signer/download/my-copy',
    '/esign/signer/download/my-copy',
  ]);
});

it('says so when the copy could not be downloaded', async () => {
  answers['/esign/signer/download/my-copy'] = () => {
    throw new Error('Your signed copy could not be read. Please try again in a few minutes.');
  };
  await open();
  const button = rowOf('Record of advice v1.2').getByRole('button', { name: /Download/ });
  fireEvent.click(button);
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith('Your signed copy could not be downloaded', {
      description: 'Your signed copy could not be read. Please try again in a few minutes.',
    }),
  );
  expect((button as HTMLButtonElement).disabled).toBe(false);
});
