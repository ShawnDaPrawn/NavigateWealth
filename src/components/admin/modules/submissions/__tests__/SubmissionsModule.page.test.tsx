/**
 * Submissions: the view and the type are in the address, a submission opens as
 * a page (?id=), unknown ids are dropped, and a delete asks first.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router';
import type { Submission } from '../types';

const base = { sourceChannel: 'website_form', payload: {}, updatedAt: '2026-11-02T00:00:00Z' };
const data = vi.hoisted(() => ({
  list: [] as unknown[],
  error: null as string | null,
  del: vi.fn().mockResolvedValue({ success: true }),
  update: vi.fn().mockResolvedValue({ success: true }),
}));
const getById = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: (m: string) => toastError(m), info: vi.fn() },
}));
vi.mock('../hooks/useSubmissions', () => ({
  useSubmissions: () => ({
    submissions: data.list,
    isLoading: false,
    error: data.error,
    updateSubmission: data.update,
    deleteSubmission: data.del,
    refetch: vi.fn(),
  }),
}));
vi.mock('../api', () => ({ submissionsApi: { getById: (id: string) => getById(id) } }));
vi.mock('../../personnel/shell', () => ({
  useCurrentUserPermissions: () => ({ canDo: () => false }),
}));
vi.mock('../components/SubmissionPage', () => ({
  SubmissionPage: (props: { submission: Submission; onClose: () => void }) => (
    <div>
      <h1>{props.submission.submitterName}</h1>
      <button onClick={props.onClose}>Back to submissions</button>
    </div>
  ),
}));

import { SubmissionsModule } from '../SubmissionsModule';

function Location() {
  return <output data-testid="search">{useLocation().search}</output>;
}
function renderAt(url = '/admin?module=submissions') {
  render(
    <MemoryRouter initialEntries={[url]}>
      <QueryClientProvider client={new QueryClient()}>
        <SubmissionsModule />
      </QueryClientProvider>
      <Location />
    </MemoryRouter>,
  );
}

const subs = [
  {
    ...base,
    id: 's-new',
    type: 'consultation',
    status: 'new',
    submitterName: 'Faizel Khan',
    submittedAt: '2026-11-03T00:00:00Z',
  },
  {
    ...base,
    id: 's-signup',
    type: 'client_signup',
    status: 'new',
    submitterName: 'Sipho Ndlovu',
    submittedAt: '2026-03-24T00:00:00Z',
  },
  {
    ...base,
    id: 's-done',
    type: 'quote',
    status: 'completed',
    submitterName: 'Megan Clarke',
    submittedAt: '2026-11-02T00:00:00Z',
  },
  {
    ...base,
    id: 's-arch',
    type: 'contact',
    status: 'archived',
    submitterName: 'Ruan Venter',
    submitterEmail: 'ruan@example.com',
    submittedAt: '2026-10-18T00:00:00Z',
  },
  {
    ...base,
    id: 's-arch2',
    type: 'will_draft',
    status: 'archived',
    submitterName: 'Zanele Khumalo',
    submittedAt: '2026-10-03T00:00:00Z',
  },
];

afterEach(() => {
  cleanup();
  data.list = [];
  data.error = null;
  data.del.mockClear();
  toastError.mockClear();
  getById.mockReset();
});

const name = (who: string) => screen.queryByRole('button', { name: who });

describe('Submissions page', () => {
  it('shows what is open, and keeps the view in the address', () => {
    data.list = subs;
    renderAt();
    expect(screen.getByRole('heading', { level: 1, name: 'Submissions' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDefined();
    expect(screen.getByRole('button', { name: /Invite a client/ })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Open 1' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(name('Faizel Khan')).not.toBeNull();
    expect(name('Megan Clarke')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Handled' }));
    expect(screen.getByTestId('search').textContent).toBe('?module=submissions&show=handled');
    expect(name('Megan Clarke')).not.toBeNull();
    expect(name('Ruan Venter')).not.toBeNull();
    expect(name('Faizel Khan')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open 1' }));
    expect(screen.getByTestId('search').textContent).toBe('?module=submissions');
  });

  it('lists sign-ups under All only, and sends the reader to Applications', () => {
    data.list = subs;
    renderAt();
    expect(name('Sipho Ndlovu')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Handled' }));
    expect(name('Sipho Ndlovu')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(name('Sipho Ndlovu')).not.toBeNull();
    expect(screen.getByRole('link', { name: 'In Applications' }).getAttribute('href')).toBe(
      '?module=applications',
    );
    expect(screen.queryByRole('button', { name: 'Make a task for Sipho Ndlovu' })).toBeNull();
  });

  it('filters archived submissions by type within Handled', () => {
    data.list = subs;
    renderAt('/admin?module=submissions&show=handled&type=contact');
    expect(name('Ruan Venter')).not.toBeNull();
    expect(name('Zanele Khumalo')).toBeNull();
  });

  it('opens a submission as a page with its id in the address', async () => {
    data.list = subs;
    renderAt('/admin?module=submissions&show=handled');
    fireEvent.click(screen.getByRole('button', { name: 'Megan Clarke' }));
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'Megan Clarke' }));
    expect(screen.getByTestId('search').textContent).toContain('&id=s-done');
    fireEvent.click(screen.getByRole('button', { name: 'Back to submissions' }));
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'Submissions' }));
    expect(screen.getByTestId('search').textContent).toBe('?module=submissions&show=handled');
  });

  it('opens the ?type=&id= link in an email, fetching one the list does not have', async () => {
    data.list = subs;
    getById.mockResolvedValue({ ...subs[1], id: 's-other', submitterName: 'Linked Person' });
    renderAt('/admin?module=submissions&type=quote&id=s-other');
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'Linked Person' }));
    expect(getById).toHaveBeenCalledWith('s-other');
  });

  it('drops an unknown submission from the address and says so', async () => {
    data.list = subs;
    getById.mockRejectedValue(new Error('404'));
    renderAt('/admin?module=submissions&id=nope');
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Submission not found'));
    await waitFor(() =>
      expect(screen.getByTestId('search').textContent).toBe('?module=submissions'),
    );
  });

  it('tells a failed load of a linked submission apart from a missing one', async () => {
    data.list = subs;
    getById.mockRejectedValue(new Error('Network down'));
    renderAt('/admin?module=submissions&id=s-x');
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't open the submission"));
  });

  it('asks before deleting', async () => {
    data.list = subs;
    renderAt();
    fireEvent.keyDown(screen.getByRole('button', { name: 'More actions for Faizel Khan' }), {
      key: 'ArrowDown',
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Delete submission?')).toBeDefined();
    expect(data.del).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(data.del).toHaveBeenCalledWith('s-new'));
  });

  it('filters by type and by search, and clears both at once', () => {
    data.list = subs;
    renderAt('/admin?module=submissions&show=all&type=contact');
    expect(name('Ruan Venter')).not.toBeNull();
    expect(name('Megan Clarke')).toBeNull();
    const search = screen.getByLabelText('Search submissions');
    fireEvent.change(search, { target: { value: 'RUAN@example' } });
    expect(name('Ruan Venter')).not.toBeNull();
    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(
      screen.getByRole('heading', { name: 'No submissions match your filters' }),
    ).toBeDefined();
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0]);
    expect(screen.getByTestId('search').textContent).toBe('?module=submissions&show=all');
    expect(name('Megan Clarke')).not.toBeNull();
  });

  it('shows the empty state and the standard error', () => {
    renderAt();
    expect(screen.getByRole('heading', { name: 'No submissions yet' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Send a form link' })).toBeDefined();
    cleanup();
    data.error = 'boom';
    renderAt();
    expect(screen.getByRole('heading', { name: 'Unable to load submissions' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeDefined();
  });

  it('says so when nothing is waiting', () => {
    data.list = subs.filter(({ status }) => status !== 'new');
    renderAt();
    expect(screen.getByRole('heading', { name: 'Nothing is waiting' })).toBeDefined();
  });
});
