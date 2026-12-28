import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { InactivityManager } from '../InactivityManager';
import { TwoFactorModal } from '../TwoFactorModal';
import { UserProfileDropdown } from '../UserProfileDropdown';
import { TwoFactorPromptModal } from '../../portal/TwoFactorPromptModal';

const { user, logout, status } = vi.hoisted(() => ({
  user: { id: 'client-1', role: 'client', accountStatus: 'approved', email: 'client@example.test' },
  logout: vi.fn(),
  status: vi.fn(),
}));
vi.mock('../AuthContext', () => ({ useAuth: () => ({ user, isAuthenticated: true, logout }) }));
vi.mock('../../../utils/auth/securityService', () => ({
  securityService: { getSecurityStatus: status },
}));
vi.mock('../../../utils/auth/sessionSync', () => ({
  onLogoutBroadcast: () => vi.fn(),
  onNavigateBroadcast: () => vi.fn(),
}));

function Path() {
  return <output>{useLocation().pathname}</output>;
}
const hint = 'nw_show_2fa_prompt';
beforeEach(() => {
  vi.clearAllMocks();
  user.role = 'client';
  user.accountStatus = 'approved';
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  sessionStorage.removeItem(hint);
});

it('warns a client at nine minutes, resets on continue, then signs out once after ten idle minutes', async () => {
  vi.useFakeTimers();
  render(
    <MemoryRouter initialEntries={['/dashboard']}>
      <InactivityManager />
      <Path />
    </MemoryRouter>,
  );
  act(() => {
    vi.advanceTimersByTime(540000);
  });
  expect(screen.getByText('Session Timeout Warning')).toBeTruthy();
  fireEvent.click(screen.getByText('Continue Session'));
  act(() => {
    vi.advanceTimersByTime(60000);
  });
  expect(screen.queryByText('Session Timeout Warning')).toBeNull();
  expect(logout).not.toHaveBeenCalled();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(540000);
  });
  expect(logout).toHaveBeenCalledOnce();
  expect(screen.getByText('/')).toBeTruthy();
});

it('does not apply the client inactivity rule to administrators', () => {
  user.role = 'admin';
  vi.useFakeTimers();
  render(
    <MemoryRouter>
      <InactivityManager />
    </MemoryRouter>,
  );
  act(() => {
    vi.advanceTimersByTime(610000);
  });
  expect(logout).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('submits only a full code, clears rejected digits and allows a successful retry', async () => {
  const verify = vi
    .fn()
    .mockResolvedValueOnce({ success: false, error: 'Code expired' })
    .mockResolvedValueOnce({ success: true });
  const verified = vi.fn();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  render(
    <TwoFactorModal
      email={user.email}
      verifyCode={verify}
      onVerified={verified}
      onCancel={vi.fn()}
      resendCode={vi.fn()}
    />,
  );
  expect(screen.getByRole('dialog', { name: 'Two-Factor Authentication' })).toBeTruthy();
  expect(screen.getByRole('group', { name: 'Enter 6-digit code' })).toBeTruthy();
  const inputs = screen.getAllByRole('textbox', { name: /^Digit \d of 6$/ }) as HTMLInputElement[];
  expect(document.activeElement).toBe(inputs[0]);
  const paste = (code: string) =>
    fireEvent.paste(inputs[0], { clipboardData: { getData: () => code } });
  paste('123');
  expect(verify).not.toHaveBeenCalled();
  paste('123-456');
  expect(await screen.findByText('Code expired')).toBeTruthy();
  expect(verified).not.toHaveBeenCalled();
  expect(inputs.map((field) => field.value).join('')).toBe('');
  expect(document.activeElement).toBe(inputs[0]);
  inputs.forEach((field, index) => fireEvent.change(field, { target: { value: String(index) } }));
  await waitFor(() => expect(verified).toHaveBeenCalledOnce());
  expect(verify.mock.calls).toEqual([['123456'], ['012345']]);
});

it('takes a code that the phone fills into the first box, and stays while it is checked', async () => {
  let answer = (_result: { success: boolean }) => {};
  const verify = vi.fn(
    () => new Promise<{ success: boolean }>((resolve) => void (answer = resolve)),
  );
  const [verified, cancel] = [vi.fn(), vi.fn()];
  render(
    <TwoFactorModal
      email={user.email}
      verifyCode={verify}
      onVerified={verified}
      onCancel={cancel}
      resendCode={vi.fn()}
    />,
  );
  const [first] = screen.getAllByRole('textbox');
  fireEvent.change(first, { target: { value: '654321' } });
  expect(verify).toHaveBeenCalledWith('654321');
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(cancel).not.toHaveBeenCalled();
  await act(async () => answer({ success: true }));
  expect(verified).toHaveBeenCalledOnce();
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(cancel).toHaveBeenCalledOnce();
});

it.each(['enabled', 'unavailable', 'disabled'])(
  'checks the current security setting before acting on a prompt hint (%s)',
  async (mode) => {
    vi.useFakeTimers();
    sessionStorage.setItem(hint, 'true');
    if (mode === 'unavailable') status.mockRejectedValueOnce(new Error('offline'));
    else status.mockResolvedValueOnce({ twoFactorEnabled: mode === 'enabled' });
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <TwoFactorPromptModal />
        <Path />
      </MemoryRouter>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(status).toHaveBeenCalledWith('client-1');
    if (mode === 'disabled') {
      fireEvent.click(screen.getByText('Set up 2FA now'));
      expect(screen.getByText('/security')).toBeTruthy();
    } else {
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByText('/dashboard')).toBeTruthy();
    }
    expect(sessionStorage.getItem(hint)).toBeNull();
  },
);

it.each(['client', 'admin'])(
  'limits the dashboard shortcut by role for an approved %s',
  async (role) => {
    user.role = role;
    const { container } = render(
      <MemoryRouter>
        <UserProfileDropdown />
      </MemoryRouter>,
    );
    fireEvent.keyDown(container.querySelector('button')!, { key: 'Enter' });
    const menu = await screen.findByRole('menu');
    expect(menu.querySelector('a[href="/security"]')).toBeTruthy();
    expect(Boolean(menu.querySelector('a[href="/admin"]'))).toBe(role === 'admin');
    fireEvent.click(screen.getByText('Sign Out'));
    expect(logout).toHaveBeenCalledOnce();
  },
);
