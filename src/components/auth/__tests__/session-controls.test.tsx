import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { InactivityManager } from '../InactivityManager';
import { TwoFactorModal } from '../TwoFactorModal';
import { UserProfileDropdown } from '../UserProfileDropdown';
import { TwoFactorPromptModal } from '../../portal/TwoFactorPromptModal';

const { user, signedIn, logout, status } = vi.hoisted(() => {
  const user = {
    id: 'client-1',
    role: 'client',
    accountStatus: 'approved',
    email: 'client@example.test',
  };
  return { user, signedIn: { user }, logout: vi.fn(), status: vi.fn() };
});
vi.mock('../AuthContext', () => ({
  useAuth: () => ({ user: signedIn.user, isAuthenticated: true, logout }),
}));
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
const LAST_ACTIVITY = 'navigate_wealth_last_activity';
beforeEach(() => {
  vi.clearAllMocks();
  user.role = 'client';
  user.accountStatus = 'approved';
  signedIn.user = user;
  localStorage.removeItem(LAST_ACTIVITY);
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
  // An idle device signs itself out, not the person's others.
  expect(logout).toHaveBeenCalledExactlyOnceWith({ onlyHere: true });
  expect(screen.getByText('/')).toBeTruthy();
});

describe('the ten idle minutes', () => {
  const MINUTE = 60_000;
  const pass = (time: number) => act(async () => void (await vi.advanceTimersByTimeAsync(time)));
  const warning = () => screen.queryByText('Session Timeout Warning');
  const open = () => {
    vi.useFakeTimers();
    const page = () => (
      <MemoryRouter>
        <InactivityManager />
      </MemoryRouter>
    );
    const { rerender } = render(page());
    return () => rerender(page());
  };

  it('are not over while somebody is at work in another tab', async () => {
    open();
    await pass(9 * MINUTE);
    expect(warning()).not.toBeNull();
    localStorage.setItem(LAST_ACTIVITY, String(Date.now()));
    await pass(10_000);
    expect(warning()).toBeNull();
    await pass(8 * MINUTE);
    expect(logout).not.toHaveBeenCalled();
    await pass(2 * MINUTE);
    expect(logout).toHaveBeenCalledOnce();
  });

  it('are not over for a tab that reads the clock a moment before the other', async () => {
    open();
    await pass(10 * MINUTE - 10_000);
    // Something is pressed there just as this tab looks, and browsers round the time.
    localStorage.setItem(LAST_ACTIVITY, String(Date.now() + 10_002));
    await pass(10_000);
    expect(logout).not.toHaveBeenCalled();
    expect(warning()).toBeNull();
  });

  it('begin again for the other tabs with whatever is done here', async () => {
    open();
    const told = () => Number(localStorage.getItem(LAST_ACTIVITY));
    const opened = Date.now();
    expect(told()).toBe(opened);
    await pass(2000);
    fireEvent.keyDown(document.body, { key: 'a' });
    expect(told()).toBe(opened); // At most every five seconds.
    await pass(MINUTE);
    fireEvent.keyDown(document.body, { key: 'b' });
    expect(told()).toBe(Date.now());
    vi.setSystemTime(Date.now() - 30 * MINUTE); // The computer's clock was wrong.
    fireEvent.keyDown(document.body, { key: 'c' });
    expect(told()).toBe(Date.now());
  });

  it('do not begin again because the data of the person was read again', async () => {
    const again = open();
    for (let minute = 0; minute < 10; minute++) {
      signedIn.user = { ...user };
      again();
      await pass(MINUTE);
    }
    expect(logout).toHaveBeenCalledOnce();
  });

  it('are over for a computer that slept longer, whatever is pressed on waking it', async () => {
    open();
    vi.setSystemTime(Date.now() + 8 * 60 * MINUTE);
    fireEvent.keyDown(document.body, { key: 'a' });
    await pass(10_000);
    expect(logout).toHaveBeenCalledOnce();
  });

  it.each(['refused', 'nonsense'])('are counted by the tab itself with storage %s', async (how) => {
    const get = vi.spyOn(Storage.prototype, 'getItem');
    const set = vi.spyOn(Storage.prototype, 'setItem');
    const refuse = () => {
      throw new Error('denied');
    };
    if (how === 'refused') [get, set].forEach((call) => call.mockImplementation(refuse));
    else get.mockReturnValue(String(Date.now() + 365 * 24 * 60 * MINUTE));
    open();
    await pass(9 * MINUTE);
    fireEvent.keyDown(document.body, { key: 'a' });
    await pass(9 * MINUTE);
    expect(logout).not.toHaveBeenCalled();
    await pass(MINUTE);
    expect(logout).toHaveBeenCalledOnce();
  });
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

it('changes only the box a digit is typed into, also when it holds one already', () => {
  render(
    <TwoFactorModal
      email={user.email}
      verifyCode={vi.fn()}
      onVerified={vi.fn()}
      onCancel={vi.fn()}
      resendCode={vi.fn()}
    />,
  );
  const inputs = screen.getAllByRole('textbox') as HTMLInputElement[];
  const holds = (index: number, value: string) =>
    fireEvent.change(inputs[index], { target: { value } });
  const shown = () => inputs.map((field) => field.value || '-').join('');
  [1, 2, 5].forEach((index) => holds(index, String(index)));
  expect(shown()).toBe('-12--5');

  // The browser puts the new digit after the old one or before it.
  holds(1, '14');
  expect(shown()).toBe('-42--5');
  expect(document.activeElement).toBe(inputs[2]);
  holds(2, '32');
  expect(shown()).toBe('-43--5');
  holds(5, '56');
  expect(shown()).toBe('-43--6');
  holds(2, '33');
  expect(shown()).toBe('-43--6');
  expect(document.activeElement).toBe(inputs[3]);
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
