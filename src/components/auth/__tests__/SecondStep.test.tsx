/**
 * The code that has to be entered again while the app stands open, and the end
 * of a session that an emailed link began.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Link } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';
import { ACCOUNT_REFUSED_EVENT } from '@/utils/api/client';
import { SecondStep } from '../SecondStep';

const { auth, logout, getSecurityStatus, sendTwoFactorCode, verifyTwoFactorCode } = vi.hoisted(
  () => ({
    auth: {} as { user: { id: string; email: string } | null; passwordOnly?: boolean },
    logout: vi.fn(async () => {}),
    getSecurityStatus: vi.fn(),
    sendTwoFactorCode: vi.fn(),
    verifyTwoFactorCode: vi.fn(),
  }),
);
vi.mock('../AuthContext', () => ({ useAuth: () => ({ ...auth, logout }) }));
vi.mock('@/utils/auth/securityService', () => ({
  securityService: { getSecurityStatus, sendTwoFactorCode, verifyTwoFactorCode },
}));

const DUE = { twoFactorEnabled: true, sessionTwoFactorVerified: false };
const DONE = { twoFactorEnabled: true, sessionTwoFactorVerified: true };

let readAgain: ReturnType<typeof vi.fn>;

function open(path = '/admin') {
  const client = new QueryClient();
  readAgain = vi.fn();
  client.invalidateQueries = readAgain as unknown as QueryClient['invalidateQueries'];
  const app = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <SecondStep />
        <Link to="/login">leave</Link>
        <Link to="/reset-password">set a password</Link>
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(app());
  return { again: () => view.rerender(app()) };
}

const refused = (detail = 'TWO_FACTOR_REQUIRED', times = 1) =>
  act(async () => {
    for (let i = 0; i < times; i++)
      window.dispatchEvent(new CustomEvent(ACCOUNT_REFUSED_EVENT, { detail }));
  });
const press = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
const question = () => screen.queryByRole('dialog', { name: 'Confirm that it is you' });
const enterCode = () =>
  act(async () => {
    fireEvent.paste(screen.getByRole('group', { name: 'Enter 6-digit code' }), {
      clipboardData: { getData: () => '123456' },
    });
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  auth.user = { id: 'staff-1', email: 'thandi@example.test' };
  auth.passwordOnly = false;
  getSecurityStatus.mockResolvedValue(DUE);
  sendTwoFactorCode.mockResolvedValue({ success: true });
  verifyTwoFactorCode.mockResolvedValue({ success: true });
});

it('asks once, sends a code when told to, and lets the work go on', async () => {
  open();
  expect(question()).toBeNull();
  await refused('TWO_FACTOR_REQUIRED', 3);
  expect(question()).not.toBeNull();
  expect(getSecurityStatus).toHaveBeenCalledExactlyOnceWith('staff-1');
  expect(sendTwoFactorCode).not.toHaveBeenCalled();

  await press('Email me a code');
  expect(sendTwoFactorCode).toHaveBeenCalledExactlyOnceWith('staff-1');
  expect(screen.getByText('th***@example.test')).toBeTruthy();
  await enterCode();
  expect(verifyTwoFactorCode).toHaveBeenCalledExactlyOnceWith('staff-1', '123456');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(readAgain).toHaveBeenCalledOnce();
  expect(logout).not.toHaveBeenCalled();
});

it.each([
  ['the step is off', 'TWO_FACTOR_REQUIRED', { twoFactorEnabled: false }],
  ['a code was entered meanwhile', 'TWO_FACTOR_REQUIRED', DONE],
  ['the account is suspended', 'ACCOUNT_SUSPENDED', DUE],
])('does not ask when %s', async (_when, code, status) => {
  getSecurityStatus.mockResolvedValue(status);
  open();
  await refused(code);
  expect(question()).toBeNull();
  expect(readAgain).not.toHaveBeenCalled();
});

it('asks at the next refused request when the server could not be asked before', async () => {
  getSecurityStatus.mockRejectedValueOnce(new Error('offline'));
  open();
  await refused();
  expect(question()).toBeNull();
  await refused();
  expect(question()).not.toBeNull();
});

it('can be put off to look at the page, and asks again', async () => {
  open();
  await refused();
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
  await waitFor(() => expect(question()).toBeNull());
  expect(logout).not.toHaveBeenCalled();
  await refused();
  expect(question()).not.toBeNull();
});

it('says why no code was sent, and tries again', async () => {
  sendTwoFactorCode.mockRejectedValueOnce(new Error('Could not send a verification code.'));
  open();
  await refused();
  await press('Email me a code');
  expect(screen.getByRole('alert').textContent).toContain('Could not send a verification code.');
  await press('Email me a code');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('group', { name: 'Enter 6-digit code' })).toBeTruthy();
});

it('goes back to the question when the code is not entered, and signs out only when told to', async () => {
  open();
  await refused();
  await press('Email me a code');
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
  await waitFor(() => expect(question()).not.toBeNull());
  expect(logout).not.toHaveBeenCalled();
  await press('Log out');
  expect(logout).toHaveBeenCalledOnce();
});

it.each(['coming back to this tab', 'asking for a code'])(
  'closes on %s once the code was entered in another tab',
  async (how) => {
    open();
    await refused();
    getSecurityStatus.mockResolvedValue(DONE);
    if (how === 'asking for a code') await press('Email me a code');
    else await act(async () => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(question()).toBeNull());
    expect(readAgain).toHaveBeenCalledOnce();
    expect(sendTwoFactorCode).not.toHaveBeenCalled();
  },
);

it('keeps the question when it cannot ask the server on coming back', async () => {
  open();
  await refused();
  getSecurityStatus.mockRejectedValueOnce(new Error('offline'));
  await act(async () => void window.dispatchEvent(new Event('focus')));
  expect(question()).not.toBeNull();
});

it('has nothing to ask of nobody', async () => {
  const { again } = open();
  await refused();
  auth.user = null;
  again();
  await waitFor(() => expect(question()).toBeNull());
  await refused();
  expect(question()).toBeNull();
  expect(getSecurityStatus).toHaveBeenCalledOnce();
});

it('ends the session of an emailed link when its page is left, not before', async () => {
  auth.user = null;
  auth.passwordOnly = true;
  open('/auth/callback');
  fireEvent.click(screen.getByText('set a password'));
  expect(logout).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('leave'));
  await waitFor(() => expect(logout).toHaveBeenCalledExactlyOnceWith({ onlyHere: true }));
});
