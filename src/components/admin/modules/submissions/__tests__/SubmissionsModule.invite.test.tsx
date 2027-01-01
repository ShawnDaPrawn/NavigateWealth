/** The header's Invite action must open its dialog in every view of the inbox. */
import { expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';

vi.mock('../hooks/useSubmissions', () => ({
  useSubmissions: () => ({
    submissions: [],
    isLoading: false,
    error: null,
    updateSubmission: vi.fn(),
    deleteSubmission: vi.fn(),
    refetch: vi.fn(),
  }),
}));

vi.mock('../../personnel/shell', () => ({
  useCurrentUserPermissions: () => ({ canDo: () => true }),
}));
vi.mock('../components/SubmissionInviteModal', () => ({
  SubmissionInviteModal: ({ open }: { open: boolean }) =>
    open ? <div role="dialog" aria-label="Invite" /> : null,
}));

import { SubmissionsModule } from '../SubmissionsModule';

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <QueryClientProvider client={new QueryClient()}>
        <SubmissionsModule />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

it.each(['open', 'handled', 'all'])('opens the invite dialog from the %s view', (show) => {
  renderAt('/admin?show=' + show);
  expect(screen.queryByRole('dialog', { name: 'Invite' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Invite a client' }));
  expect(screen.getByRole('dialog', { name: 'Invite' })).toBeTruthy();
});
