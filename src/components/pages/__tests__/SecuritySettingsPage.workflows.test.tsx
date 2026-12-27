import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SecuritySettingsPage } from '../SecuritySettingsPage';

const service = vi.hoisted(() => ({
  getSecurityStatus: vi.fn(),
  getActivityLogs: vi.fn(),
  updatePassword: vi.fn(),
  toggleTwoFactor: vi.fn(),
  sendTwoFactorCode: vi.fn(),
  verifyTwoFactorCode: vi.fn(),
  requestEmailChange: vi.fn(),
  resendEmailChangeCodes: vi.fn(),
  verifyEmailChange: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const logout = vi.fn();
vi.mock('sonner', () => ({ toast }));
vi.mock('../../../utils/auth/securityService', () => ({ securityService: service }));
vi.mock('../../client/communication/components/PushDeviceCard', () => ({
  PushDeviceCard: () => null,
}));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'client', email: 'client@example.test' }, logout }),
}));

const pending = {
  requestId: 'change',
  newEmail: 'new@example.test',
  requiresCurrentEmailCode: true,
  currentEmailVerified: false,
};
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const input = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const enter = (name: string, value: string) => fireEvent.change(input(name), { target: { value } });

beforeEach(() => {
  vi.resetAllMocks();
  service.getActivityLogs.mockResolvedValue([]);
  service.getSecurityStatus.mockResolvedValue({
    twoFactorEnabled: false,
    twoFactorMethod: 'email',
  });
  logout.mockResolvedValue(undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function open(section: string) {
  await act(async () => {
    render(<SecuritySettingsPage />, { wrapper: MemoryRouter });
  });
  click(section);
}

it.each([
  [1, 'Yesterday', 65],
  [14, '14 days ago', 65],
  [31, '1 month ago', 65],
  [90, '3 months ago', 55],
  [180, '6 months ago', 45],
  [366, '1 year ago', 45],
  [730, '2 years ago', 45],
] as const)('reflects a password change %d days ago in the score', async (days, age, score) => {
  service.getSecurityStatus.mockResolvedValue({
    passwordLastChanged: new Date(Date.now() - days * 86400000).toISOString(),
  });
  await open('Change password');
  expect(screen.getByText('Last changed: ' + age)).toBeTruthy();
  expect(screen.getByText(score + ' out of 100')).toBeTruthy();
  expect(screen.getByText(score >= 60 ? 'Good' : 'Could be stronger')).toBeTruthy();
});

it('tracks password strength, independent visibility and clears the fields after saving', async () => {
  await open('Change password');
  expect(button('Update Password').disabled).toBe(true);
  enter('Current Password', 'test-old');
  enter('New Password', 'abc');
  expect(screen.getByText('Weak')).toBeTruthy();
  enter('New Password', 'Testing2');
  expect(screen.getByText('Fair')).toBeTruthy();
  enter('New Password', 'TestFixture!9');
  expect(screen.getByText('Very Strong')).toBeTruthy();
  enter('Confirm New Password', 'TestFixture!9');
  click('Show current password');
  expect(input('Current Password').type).toBe('text');
  expect(input('Confirm New Password').type).toBe('password');
  click('Show confirm password');
  expect(input('Confirm New Password').type).toBe('text');
  click('Hide confirm password');
  click('Hide current password');
  click('Update Password');
  expect(button('Updating').disabled).toBe(true);
  await waitFor(() => expect(input('New Password').value).toBe(''));
  expect(service.updatePassword).toHaveBeenCalledWith('client', 'test-old', 'TestFixture!9');
  expect(input('Current Password').value).toBe('');
  expect(input('Confirm New Password').value).toBe('');
});

it('says that the settings could not be read, instead of showing two-step sign-in as off', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  service.getSecurityStatus
    .mockRejectedValueOnce(new Error('Network error'))
    .mockResolvedValue({ twoFactorEnabled: true, twoFactorMethod: 'email' });
  await open('Two-step sign-in');

  expect(screen.getByRole('alert').textContent).toContain('could not check your security settings');
  expect(screen.queryByText('off')).toBeNull();
  expect(screen.queryByText(/out of 100/)).toBeNull();
  expect(screen.queryByRole('switch')).toBeNull();
  click('Change password');
  expect(screen.queryByText(/Last changed/)).toBeNull();

  click('Try again');
  expect(await screen.findByText('on')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('says that the activity could not be read, instead of "No recent activity found"', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  service.getActivityLogs
    .mockRejectedValueOnce(new Error('Network error'))
    .mockResolvedValue([
      { id: '1', type: 'login', timestamp: '2026-12-01T08:00:00Z', success: true },
    ]);
  await open('Sign-in activity');

  expect(screen.getByRole('alert').textContent).toContain('could not load your sign-in activity');
  expect(screen.queryByText('No recent activity found.')).toBeNull();

  click('Try again');
  expect(await screen.findByText('Login')).toBeTruthy();
});

it('does not ask for a code that was never sent', async () => {
  service.sendTwoFactorCode.mockRejectedValue(
    new Error('Could not send a verification code. Please try again.'),
  );
  await open('Two-step sign-in');
  fireEvent.click(screen.getByRole('switch'));

  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      'Could not send a verification code. Please try again.',
    ),
  );
  expect(screen.queryByText('Verify Code')).toBeNull();
  expect(screen.getByRole<HTMLButtonElement>('switch').disabled).toBe(false);
});

it('requires a verified code to enable two-step sign-in and allows the client to turn it off', async () => {
  service.sendTwoFactorCode.mockResolvedValue({ success: true });
  service.verifyTwoFactorCode.mockResolvedValue({ success: true });
  await open('Two-step sign-in');
  const toggle = screen.getByRole('switch');
  fireEvent.click(toggle);
  expect(service.sendTwoFactorCode).toHaveBeenCalledWith('client', 'client@example.test');
  expect(
    (await screen.findByRole<HTMLButtonElement>('button', { name: 'Verify Code' })).disabled,
  ).toBe(true);
  expect(service.toggleTwoFactor).not.toHaveBeenCalled();
  fireEvent.paste(screen.getAllByRole('textbox')[0], {
    clipboardData: { getData: () => '123 456' },
  });
  await screen.findByText('Delivery Method');
  expect(service.verifyTwoFactorCode).toHaveBeenCalledWith('client', '123456');
  expect(service.toggleTwoFactor).toHaveBeenCalledWith('client', true, 'email');
  expect(screen.queryByText('Verify Your Email')).toBeNull();
  fireEvent.click(toggle);
  await waitFor(() => expect(screen.queryByText('Delivery Method')).toBeNull());
  expect(service.toggleTwoFactor).toHaveBeenLastCalledWith('client', false, 'email');
});

it('locks the two-step switch when a staff role requires it', async () => {
  service.getSecurityStatus.mockResolvedValue({
    twoFactorEnabled: true,
    twoFactorRequiredByRole: true,
  });
  await open('Two-step sign-in');
  expect(screen.getByText(/required for your staff role/)).toBeTruthy();
  const toggle = screen.getByRole('switch');
  expect(toggle.hasAttribute('disabled')).toBe(true);
  fireEvent.click(toggle);
  expect(service.toggleTwoFactor).not.toHaveBeenCalled();
});

it('requires both email codes and signs out only after successful verification requiring reauthentication', async () => {
  service.requestEmailChange.mockResolvedValue({ pendingEmailChange: pending });
  service.resendEmailChangeCodes.mockResolvedValue({ pendingEmailChange: pending });
  service.verifyEmailChange
    .mockRejectedValueOnce(new Error('Expired'))
    .mockResolvedValue({ requiresReauth: true });
  await open('Sign-in email');
  expect(input('Current sign-in email').readOnly).toBe(true);
  enter('New sign-in email', 'New@Example.test');
  expect(button('Send Verification Codes').disabled).toBe(true);
  enter('Current password', 'test-current');
  click('Send Verification Codes');
  expect(button('Sending Codes').disabled).toBe(true);
  await screen.findByText('Verification in progress');
  expect(service.requestEmailChange).toHaveBeenCalledWith('client', {
    newEmail: pending.newEmail,
    currentPassword: 'test-current',
  });
  expect(input('New sign-in email').disabled).toBe(true);
  await act(async () => {
    click('Resend Codes');
  });
  expect(service.resendEmailChangeCodes).toHaveBeenCalledWith('client', {
    requestId: 'change',
    target: 'both',
  });
  enter('Code sent to your new email', '222222');
  expect(button('Confirm Email Change').disabled).toBe(true);
  enter('Code sent to your current email', '111111');
  vi.spyOn(console, 'error').mockImplementationOnce(() => {});
  click('Confirm Email Change');
  expect(button('Verifying').disabled).toBe(true);
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Expired'));
  expect(logout).not.toHaveBeenCalled();
  enter('Code sent to your new email', '333333');
  vi.useFakeTimers();
  await act(async () => {
    click('Confirm Email Change');
  });
  expect(service.verifyEmailChange).toHaveBeenLastCalledWith('client', {
    requestId: 'change',
    currentEmailCode: '111111',
    newEmailCode: '333333',
  });
  expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('sign in again'));
  expect(logout).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(900);
  expect(logout).toHaveBeenCalledOnce();
});

it('resumes a partially verified change without requesting the current address code again', async () => {
  service.getSecurityStatus.mockResolvedValueOnce({
    pendingEmailChange: { ...pending, currentEmailVerified: true },
  });
  service.verifyEmailChange.mockResolvedValue({ requiresReauth: false });
  await open('Sign-in email');
  expect(screen.getByText(/current email address has been verified/)).toBeTruthy();
  expect(screen.queryByLabelText('Code sent to your current email')).toBeNull();
  enter('Code sent to your new email', '444444');
  click('Confirm Email Change');
  await screen.findByText('Send Verification Codes');
  expect(service.verifyEmailChange).toHaveBeenCalledWith('client', {
    requestId: 'change',
    currentEmailCode: undefined,
    newEmailCode: '444444',
  });
  expect(logout).not.toHaveBeenCalled();
});

it('goes back to the start when the codes have expired', async () => {
  service.getSecurityStatus
    .mockResolvedValueOnce({ pendingEmailChange: pending })
    .mockResolvedValue({ pendingEmailChange: null });
  service.verifyEmailChange.mockRejectedValue(new Error('Please start again.'));
  vi.spyOn(console, 'error').mockImplementationOnce(() => {});
  await open('Sign-in email');
  enter('Code sent to your current email', '111111');
  enter('Code sent to your new email', '222222');
  click('Confirm Email Change');
  await screen.findByText('Send Verification Codes');
  expect(toast.error).toHaveBeenCalledWith('Please start again.');
  expect(input('New sign-in email').disabled).toBe(false);
});

it('lets the client correct a mistyped address before the change is confirmed', async () => {
  service.getSecurityStatus.mockResolvedValue({ pendingEmailChange: pending });
  await open('Sign-in email');
  expect(input('New sign-in email').value).toBe('new@example.test');
  click('Use a different address');
  expect(input('New sign-in email').disabled).toBe(false);
  expect(input('New sign-in email').value).toBe('');
  expect(button('Send Verification Codes')).toBeTruthy();
});
