/** Colleagues whom the server takes for somebody else are named, and put right only when asked. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Personnel } from '../../types';

const mocks = vi.hoisted(() => ({ roles: {} as Record<string, unknown>, set: vi.fn() }));
vi.mock('../../hooks', () => ({
  useAccountRoles: () => mocks.roles,
  useSetAccountRoles: () => ({ mutate: mocks.set, isPending: false }),
}));
import { AccountRolesNotice } from '../AccountRolesNotice';

const team = [
  { id: 'a', firstName: 'Ann', lastName: "O'Admin", email: 'ann@example.test' },
  { id: 'b', firstName: 'Ben', lastName: 'Adviser', email: 'ben@example.test' },
] as Personnel[];
const account = (id: string, kvRole: string, serverRole: string | undefined) => ({
  id,
  email: `${id}@example.test`,
  kvRole,
  serverRole,
  action: 'updated',
});

beforeEach(() => {
  mocks.roles = {
    data: {
      details: [
        account('a', 'admin', 'client'),
        account('b', 'adviser', 'adviser'),
        account('gone', 'compliance', 'admin'),
        account('unknown', 'adviser', undefined),
      ],
    },
  };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('says who does not have the role shown here, and leaves out who has', () => {
  render(<AccountRolesNotice team={team} />);
  const text = screen.getByRole('status').textContent;
  expect(text).toContain("Ann O'Admin: Administrator here, a client when signed in.");
  // Somebody the list does not hold is named by the address of the account.
  expect(text).toContain(
    'gone@example.test: Compliance Officer here, Administrator when signed in.',
  );
  expect(text).not.toContain('Ben');
  expect(text).not.toContain('unknown');
});

it('sets the roles only after it was asked, naming who gets what', async () => {
  render(<AccountRolesNotice team={team} />);
  fireEvent.click(screen.getByRole('button', { name: 'Set their role' }));
  const question = await screen.findByRole('alertdialog');
  expect(question.textContent).toContain(
    "Ann O'Admin, Administrator; gone@example.test, Compliance",
  );
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(mocks.set).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Set their role' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Set the role' }));
  await waitFor(() => expect(mocks.set).toHaveBeenCalledOnce());
});

it('says nothing while it is not known, and when all is right', () => {
  mocks.roles = { data: undefined };
  const { container, rerender } = render(<AccountRolesNotice team={team} />);
  expect(container.textContent).toBe('');
  mocks.roles = { data: { details: [account('b', 'adviser', 'adviser')] } };
  rerender(<AccountRolesNotice team={team} />);
  expect(container.textContent).toBe('');
});
