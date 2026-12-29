/**
 * InviteUserDialog — Render / Characterization Test (Phase 4)
 * ============================================================
 *
 * Locks the dialog title ("Invite Team Member"), the primary submit button,
 * and the role selection cards for this 886-line Phase 6 decomposition target.
 *
 * No API calls — the component delegates submission via onInvite / onCreateAccount
 * callback props, so no HTTP mocking is required.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils';

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { InviteUserDialog } from '../InviteUserDialog';

const noop = vi.fn();
const noopInvite = vi.fn().mockResolvedValue(true);

beforeEach(() => {
  vi.clearAllMocks();
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('InviteUserDialog', () => {
  it('shows "Invite Team Member" dialog title when open', () => {
    render(<InviteUserDialog open={true} onOpenChange={noop} onInvite={noopInvite} />);

    expect(screen.getAllByText('Invite Team Member').length).toBeGreaterThan(0);
  });

  it('shows the Send Invitation submit button when open in invite mode', () => {
    render(<InviteUserDialog open={true} onOpenChange={noop} onInvite={noopInvite} />);

    expect(screen.getByRole('button', { name: /send invitation/i })).toBeTruthy();
  });

  it('shows Financial Adviser role card when open', () => {
    render(<InviteUserDialog open={true} onOpenChange={noop} onInvite={noopInvite} />);

    expect(screen.getAllByText('Financial Adviser').length).toBeGreaterThan(0);
  });
});

const details = { firstName: 'Sam', lastName: 'Example', email: 'staff@example.test' };
function fillDetails() {
  for (const [field, value] of Object.entries(details)) {
    fireEvent.change(document.getElementById('invite-' + field)!, { target: { value } });
  }
}

it('blocks incomplete invitations and keeps explicit module choices on a retry', async () => {
  const invite = vi
    .fn()
    .mockRejectedValueOnce(new Error('Invite unavailable'))
    .mockResolvedValueOnce(true);
  render(<InviteUserDialog open onOpenChange={vi.fn()} onInvite={invite} />);
  const send = screen.getByRole('button', { name: 'Send Invitation' });
  fireEvent.click(send);
  await screen.findByText('Invalid email address');
  expect(invite).not.toHaveBeenCalled();
  fillDetails();
  fireEvent.click(screen.getByRole('button', { name: /Paraplanner/ }));
  fireEvent.click(screen.getByRole('button', { name: /modules enabled/ }));
  fireEvent.click(screen.getByText('Revoke All'));
  fireEvent.click(screen.getByRole('switch', { name: 'Calendar' }));
  fireEvent.click(send);
  await screen.findByText('Invite unavailable');
  expect(invite).toHaveBeenCalledExactlyOnceWith({
    ...details,
    role: 'paraplanner',
    moduleAccess: ['calendar'],
  });
  fireEvent.click(send);
  await screen.findByText(/Invitation sent successfully/);
  expect(invite.mock.calls[1]).toEqual(invite.mock.calls[0]);
});

it('reports a missing setup link on direct creation and waits for the admin to finish', async () => {
  const create = vi.fn().mockResolvedValue({ recoveryLink: null });
  render(
    <InviteUserDialog open onOpenChange={noop} onInvite={noopInvite} onCreateAccount={create} />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Create Account' }));
  fillDetails();
  fireEvent.submit(screen.getByLabelText(/Email Address/).closest('form')!);
  expect(await screen.findByText(/No recovery link was generated/)).toBeTruthy();
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ ...details, role: 'adviser' }));
  expect(noopInvite).not.toHaveBeenCalled();
  expect(noop).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(noop).toHaveBeenCalledWith(false);
});

it('says that only an administrator can open the admin, before and after creating the account', async () => {
  const create = vi.fn().mockResolvedValue({ recoveryLink: 'https://example.test/set-password' });
  render(
    <InviteUserDialog open onOpenChange={noop} onInvite={noopInvite} onCreateAccount={create} />,
  );
  const cannot = () => screen.queryByText(/A (.*) cannot open the admin yet\./)?.textContent;
  expect(cannot()).toBe('A Financial Adviser cannot open the admin yet.');
  fireEvent.click(screen.getByRole('button', { name: /^Compliance Officer/ }));
  expect(cannot()).toBe('A Compliance Officer cannot open the admin yet.');
  fireEvent.click(screen.getByRole('button', { name: /^Administrator/ }));
  expect(cannot()).toBeUndefined();

  fireEvent.click(screen.getByRole('button', { name: /^Paraplanner/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Create Account' }));
  fillDetails();
  fireEvent.submit(screen.getByLabelText(/Email Address/).closest('form')!);
  await screen.findByText('Account Created');
  expect(cannot()).toBe('A Paraplanner cannot open the admin yet.');
  expect(screen.queryByText(/confirm view access/)).toBeNull();
});
