import { fireEvent, renderWithQueryClient as render, screen, waitFor, within } from '@/test/utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { SecurityTab } from '../SecurityTab';
import type { ActivityLogEntry, SecurityStatus } from '../securityTabModel';
import { clientKeys } from '../../hooks/queryKeys';

// Keep the email-change service, dialogs, activity table and form controls real.
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('@/utils/push/pushApi', () => ({
  pushApi: { adminOverview: async () => ({ devices: [], history: [] }) },
}));
vi.mock('@/utils/api/client', () => ({ api }));
vi.mock('@/utils/supabase/client', () => ({ getSupabaseClient: vi.fn() }));
vi.mock('@/components/auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'staff-1' } }) }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));

const client = { id: 'client-42', firstName: 'Alex', lastName: 'Lee', email: 'alex@example.com' };
const root = '/security/client-42';
const active = { suspended: false, twoFactorEnabled: false };
const suspended = {
  ...active,
  suspended: true,
  suspendedAt: '2026-01-04T17:00:00Z',
  suspendedReason: 'Reported lost device',
};

function serve(status: SecurityStatus = active, logs: ActivityLogEntry[] = []) {
  api.get.mockImplementation(async (path) => {
    if (path === root + '/status') return { success: true, status };
    if (path === root + '/activity?limit=50') return { success: true, logs };
    throw new Error('Unexpected endpoint ' + path);
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  serve();
});

afterEach(() => vi.restoreAllMocks());

async function openTab() {
  render(<SecurityTab selectedClient={client} />);
  await screen.findByText('No activity recorded.');
}

function button(name: string) {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe('security status and activity', () => {
  it('withholds account controls after a failed read and retries both status and activity', async () => {
    serve({ ...suspended, deleted: true });
    api.get.mockRejectedValueOnce(new Error('Temporarily unavailable'));
    render(<SecurityTab selectedClient={client} />);
    await screen.findByText("Couldn't load security");
    expect(screen.queryByText('Active')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    fireEvent.click(button('Show details'));
    screen.getByText('Temporarily unavailable');
    fireEvent.click(button('Try again'));
    await screen.findByText('Closed');
    expect(api.get).toHaveBeenCalledTimes(4);
  });

  it('shows the five newest events in order and includes older failures in the audit log', async () => {
    const events = [
      'signup',
      'login',
      'account_locked',
      'password_reset',
      '2fa_enabled',
      'ip_change',
    ];
    const logs = events.map((type, i) => ({
      id: String(i),
      type,
      timestamp: '2026-02-0' + (i + 1) + 'T10:00:00Z',
      success: i !== 0,
      errorMessage: i === 0 ? 'Registration cancelled' : undefined,
      by: i === 4 ? undefined : 'Reviewer ' + i,
    }));
    serve(active, logs);
    render(<SecurityTab selectedClient={client} />);
    await screen.findByText('IP Change');
    expect(
      screen
        .getAllByRole<HTMLTableRowElement>('row')
        .slice(1)
        .map((row) => row.cells[1].textContent),
    ).toEqual(['IP Change', '2FA Enabled', 'Password Reset', 'Account Locked', 'Login']);
    const doers = (column: number) =>
      screen
        .getAllByRole<HTMLTableRowElement>('row')
        .slice(1)
        .map((row) => row.cells[column].textContent);
    expect(doers(2)).toEqual(['Reviewer 5', '—', 'Reviewer 3', 'Reviewer 2', 'Reviewer 1']);
    expect(screen.queryByText('Signup')).toBeNull();
    fireEvent.click(button('Full security audit log'));
    screen.getByText(/1 failed/);
    screen.getByText('Registration cancelled');
    expect(screen.getAllByRole('row')).toHaveLength(7);
    // The full list says who it was as well.
    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toContain('By');
    screen.getByText('Reviewer 0');
    fireEvent.click(button('Hide full audit log'));
    expect(screen.queryByText('Registration cancelled')).toBeNull();
    serve(active);
    fireEvent.click(button('Refresh security activity'));
    await screen.findByText('No activity recorded.');
  });
});

describe('client access', () => {
  it('requires a suspension reason, retains it on error, and lets staff explicitly restore access', async () => {
    api.post
      .mockResolvedValueOnce({ success: false, error: 'Cannot suspend' })
      .mockResolvedValueOnce({ success: true, status: suspended })
      .mockResolvedValueOnce({ success: true, status: active });
    await openTab();
    fireEvent.click(button('Suspend access'));
    fill('Reason for suspension', '   ');
    expect(button('Suspend account').disabled).toBe(true);
    fill('Reason for suspension', suspended.suspendedReason);
    fireEvent.click(button('Suspend account'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Cannot suspend'));
    screen.getByDisplayValue(suspended.suspendedReason);
    fireEvent.click(button('Suspend account'));
    await screen.findByText('Suspended');
    expect(api.post).toHaveBeenLastCalledWith(root + '/suspend', {
      suspended: true,
      reason: suspended.suspendedReason,
      adminId: 'staff-1',
    });
    screen.getByText(/Reason: Reported lost device/);
    fireEvent.click(button('Unsuspend access'));
    fireEvent.click(button('Cancel'));
    expect(api.post).toHaveBeenCalledTimes(2);
    fireEvent.click(button('Unsuspend access'));
    fireEvent.click(button('Unsuspend'));
    await screen.findByText('Active');
    expect(api.post).toHaveBeenLastCalledWith(root + '/suspend', {
      suspended: false,
      adminId: 'staff-1',
    });
    expect(screen.queryByText(/Reported lost device/)).toBeNull();
  });

  it('keeps two-factor authentication enabled until the server confirms a change', async () => {
    serve({ ...active, twoFactorEnabled: true });
    const save = Promise.withResolvers<unknown>();
    api.post
      .mockReturnValueOnce(save.promise)
      .mockResolvedValueOnce({ success: true, status: active });
    await openTab();
    const toggle = screen.getByRole<HTMLButtonElement>('switch', {
      name: 'Two-factor authentication',
    });
    fireEvent.click(toggle);
    expect(toggle.disabled).toBe(true);
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(api.post).toHaveBeenCalledExactlyOnceWith(root + '/2fa', {
      enabled: false,
      method: 'email',
    });
    save.resolve({ success: false, error: 'No permission' });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('No permission'));
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'));
    screen.getByText('Disabled');
  });

  it('enforces password length, honors email opt-out and clears the value on success', async () => {
    api.post.mockResolvedValueOnce({ success: true });
    await openTab();
    fireEvent.click(button('Reset password'));
    const dialog = within(screen.getByRole('dialog'));
    const submit = dialog.getByRole<HTMLButtonElement>('button', { name: 'Reset password' });
    fill('New password', '11-letters!');
    expect(submit.disabled).toBe(true);
    dialog.getByText('Password must be at least 12 characters long');
    fill('New password', 'Demo-value-34');
    fireEvent.click(button('Show password'));
    expect(screen.getByLabelText<HTMLInputElement>('New password').type).toBe('text');
    fireEvent.click(
      screen.getByRole('checkbox', {
        name: 'Email the client a link to choose their own password',
      }),
    );
    fireEvent.click(submit);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.post).toHaveBeenCalledExactlyOnceWith(root + '/password', {
      currentPassword: 'admin-override',
      newPassword: 'Demo-value-34',
      emailPassword: false,
    });
    expect(api.get).toHaveBeenCalledTimes(4);
    fireEvent.click(button('Reset password'));
    const password = screen.getByLabelText<HTMLInputElement>('New password');
    expect(password.type).toBe('password');
    expect(password.value).toBe('');
  });

  it('says when the client could not be emailed after a reset', async () => {
    api.post.mockResolvedValueOnce({ success: true, linkSent: false });
    await openTab();
    fireEvent.click(button('Reset password'));
    fill('New password', 'Demo-value-34');
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'Reset password' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(toast.warning).toHaveBeenCalledWith(
      expect.stringContaining('the email to the client could not be sent'),
      expect.anything(),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });
});

const pendingChange = (requestId: string, newEmail: string) => ({
  requestId,
  newEmail,
  initiatedAt: '2026-01-04T17:00:00Z',
  expiresAt: '2026-01-04T17:15:00Z',
  requiresCurrentEmailCode: false,
  currentEmailVerified: false,
  newEmailVerified: false,
});

describe('changing the sign-in address', () => {
  it.each(['Resend code', 'Confirm email change'])(
    'can start again when "%s" finds that the server ended the change',
    async (step) => {
      serve({ ...active, pendingEmailChange: pendingChange('change-1', 'alex.new@example.com') });
      api.post.mockResolvedValueOnce({ success: false, error: 'Please start again.' });
      await openTab();
      fireEvent.click(button('Enter code'));
      fill('Verification code from the new email', '123456');
      serve();
      fireEvent.click(button(step));
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Please start again.'));
      await screen.findByRole('button', { name: 'Change email' });
    },
  );

  it('displays and validates the sign-in alias even when mail goes to a shared address', async () => {
    const signInEmail = 'alex+client@example.com';
    render(<SecurityTab selectedClient={{ ...client, signInEmail }} />);
    await screen.findByText('No activity recorded.');
    screen.getByText(/Signs in with a linked alias/);
    screen.getByText('Mail is delivered to ' + client.email + '.');
    screen.getByText(signInEmail);
    fireEvent.click(button('Change email'));
    expect(screen.getByLabelText<HTMLInputElement>('Current sign-in email').value).toBe(
      signInEmail,
    );
    fill('New sign-in email', signInEmail.toUpperCase());
    fireEvent.click(button('Send verification code'));
    expect(toast.error).toHaveBeenCalledWith('New email must be different from the current email');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('resets an email draft when a refreshed record changes only the alias', async () => {
    const { rerender } = render(<SecurityTab selectedClient={client} />);
    await screen.findByText('No activity recorded.');
    fireEvent.click(button('Change email'));
    fill('New sign-in email', 'draft@example.com');
    const signInEmail = 'alex+updated@example.com';
    rerender(<SecurityTab selectedClient={{ ...client, signInEmail }} />);
    expect(screen.getByLabelText<HTMLInputElement>('Current sign-in email').value).toBe(
      signInEmail,
    );
    expect(screen.getByLabelText<HTMLInputElement>('New sign-in email').value).toBe('');
    expect(button('Send verification code').disabled).toBe(true);
  });

  it('keeps the alias through failed requests and removes the mailbox notice only after verification', async () => {
    const signInEmail = 'alex+client@example.com';
    const newEmail = 'personal@example.com';
    const pendingEmailChange = pendingChange('personal-1', newEmail);
    api.post
      .mockResolvedValueOnce({ success: false, error: 'Address unavailable' })
      .mockResolvedValueOnce({ success: true, pendingEmailChange })
      .mockResolvedValueOnce({ success: false, error: 'Please wait before resending' })
      .mockResolvedValueOnce({ success: true, email: newEmail });
    const { queryClient } = render(<SecurityTab selectedClient={{ ...client, signInEmail }} />);
    const shown = [clientKeys.detail(client.id), clientKeys.profile(client.id), clientKeys.lists()];
    const outOfDate = () => shown.map((key) => queryClient.getQueryState(key)?.isInvalidated);
    for (const key of shown) queryClient.setQueryData(key, 'the address of before');
    await screen.findByText('No activity recorded.');
    fireEvent.click(button('Change email'));
    fill('New sign-in email', newEmail);
    fireEvent.click(button('Send verification code'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Address unavailable'));
    expect(screen.getByLabelText<HTMLInputElement>('New sign-in email').value).toBe(newEmail);
    serve({ ...active, pendingEmailChange });
    fireEvent.click(button('Send verification code'));
    const code = await screen.findByLabelText('Verification code from the new email');
    fireEvent.click(button('Resend code'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Please wait before resending'));
    expect(screen.getByLabelText<HTMLInputElement>('Current sign-in email').value).toBe(
      signInEmail,
    );
    serve();
    expect(outOfDate()).toEqual([false, false, false]);
    fireEvent.change(code, { target: { value: '234567' } });
    fireEvent.click(button('Confirm email change'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.post).toHaveBeenLastCalledWith(root + '/email-change/verify', {
      requestId: 'personal-1',
      newEmailCode: '234567',
    });
    // The page's header, the contact details and the client list are read again.
    expect(outOfDate()).toEqual([true, true, true]);
    screen.getByText(newEmail);
    expect(screen.queryByText(/Signs in with a linked alias/)).toBeNull();
    expect(screen.queryByText(/Mail is delivered to/)).toBeNull();
  });

  it('rejects an unchanged email and keeps the current address until the new one is verified', async () => {
    const newEmail = 'alex.new@example.com';
    const pendingEmailChange = pendingChange('change-1', newEmail);
    api.post
      .mockResolvedValueOnce({ success: true, pendingEmailChange })
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ success: false, error: 'Incorrect code' })
      .mockResolvedValueOnce({ success: true, email: newEmail });
    await openTab();
    fireEvent.click(button('Change email'));
    fill('New sign-in email', client.email.toUpperCase());
    fireEvent.click(button('Send verification code'));
    expect(toast.error).toHaveBeenCalledWith('New email must be different from the current email');
    expect(api.post).not.toHaveBeenCalled();
    fill('New sign-in email', newEmail.toUpperCase());
    serve({ ...active, pendingEmailChange });
    fireEvent.click(button('Send verification code'));
    const code = await screen.findByLabelText('Verification code from the new email');
    expect(api.post).toHaveBeenCalledExactlyOnceWith(root + '/email-change/request', { newEmail });
    expect(button('Confirm email change').disabled).toBe(true);
    fireEvent.click(button('Resend code'));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('New email verification code resent'),
    );
    expect(api.post).toHaveBeenLastCalledWith(root + '/email-change/resend', {
      requestId: 'change-1',
      target: 'new',
    });
    fireEvent.change(code, { target: { value: '123456' } });
    fireEvent.click(button('Confirm email change'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Incorrect code'));
    expect(screen.getByLabelText<HTMLInputElement>('Current sign-in email').value).toBe(
      client.email,
    );
    serve();
    fireEvent.change(code, { target: { value: '654321' } });
    fireEvent.click(button('Confirm email change'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.post).toHaveBeenLastCalledWith(root + '/email-change/verify', {
      requestId: 'change-1',
      newEmailCode: '654321',
    });
    screen.getByText(newEmail);
    expect(screen.queryByText(client.email)).toBeNull();
  });
});
