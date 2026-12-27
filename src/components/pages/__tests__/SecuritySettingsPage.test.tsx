import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

vi.mock('../../client/communication/components/PushDeviceCard', () => ({
  PushDeviceCard: () => null,
}));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'c1', email: 'c@example.com' }, logout: vi.fn() }),
}));

const settings = vi.hoisted(() => ({
  twoFactorEnabled: false,
  twoFactorMethod: 'email',
  passwordLastChanged: null as string | null,
  pendingEmailChange: null,
}));
const typed = vi.hoisted(() => ({ currentPassword: '', newPassword: '', confirmPassword: '' }));
vi.mock('../../../hooks/useSecuritySettings', () => ({
  useSecuritySettings: () => ({
    isLoading: false,
    activityLoading: false,
    statusState: 'ready',
    passwordData: typed,
    emailChangeData: {},
    securitySettings: settings,
    activityLogs: [],
    handlePasswordChange: vi.fn(),
    handleEmailChangeField: vi.fn(),
    updatePassword: vi.fn(),
    toggleTwoFactor: vi.fn(),
    verifyTwoFactorCode: vi.fn(),
    sendTwoFactorCode: vi.fn(),
    requestEmailChange: vi.fn(),
    verifyEmailChange: vi.fn(),
    resendEmailChangeCodes: vi.fn(),
  }),
}));

const { SecuritySettingsPage } = await import('../SecuritySettingsPage');

function open() {
  return render(
    <MemoryRouter>
      <SecuritySettingsPage />
    </MemoryRouter>,
  );
}

describe('Sign-in and security', () => {
  it('says what protects the sign-in and leads to the step that would strengthen it', () => {
    settings.twoFactorEnabled = false;
    open();
    const [card] = screen.getAllByRole('region', { name: 'How well your sign-in is protected' });
    expect(within(card).getByText('Could be stronger')).toBeTruthy();
    expect(within(card).getByText('off')).toBeTruthy();
    expect(within(card).getByText('not recorded')).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: 'Turn on two-step sign-in' }));
    expect(screen.getByText('Two-step sign-in', { selector: '.ds-h2' })).toBeTruthy();
  });

  it('does not call a password strong that would be refused', () => {
    typed.newPassword = 'Tr0ut!9x';
    const { unmount } = open();
    const show = () => fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
    show();
    expect(screen.getByText('At least 12 characters')).toBeTruthy();
    expect(screen.queryByText(/^(Very )?Strong$/)).toBeNull();
    unmount();

    typed.newPassword = 'Kh1mba!Zwelithu#7';
    open();
    show();
    expect(screen.getByText('Very Strong')).toBeTruthy();
    typed.newPassword = '';
  });

  it('names its sections in plain words and drops the step once two-step sign-in is on', () => {
    settings.twoFactorEnabled = true;
    settings.passwordLastChanged = new Date().toISOString();
    open();
    const nav = screen.getByRole('navigation', { name: 'Sign-in and security sections' });
    for (const name of [
      'Sign-in activity',
      'Change password',
      'Sign-in email',
      'Two-step sign-in',
    ]) {
      expect(within(nav).getByRole('button', { name })).toBeTruthy();
    }
    const [card] = screen.getAllByRole('region', { name: 'How well your sign-in is protected' });
    expect(within(card).getByText('Well protected')).toBeTruthy();
    expect(within(card).queryByRole('button')).toBeNull();
  });
});
