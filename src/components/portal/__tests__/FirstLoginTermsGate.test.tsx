import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { FirstLoginTermsGate } from '../FirstLoginTermsGate';

const { auth, currentUser, profile, refreshUser } = vi.hoisted(() => ({
  currentUser: vi.fn(),
  auth: { getUser: vi.fn(), updateUser: vi.fn() },
  profile: { get: vi.fn(), post: vi.fn() },
  refreshUser: vi.fn(),
}));

vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ user: currentUser(), refreshUser }),
}));
vi.mock('../../../utils/supabase/client', () => ({ createClient: () => ({ auth }) }));
vi.mock('../../../utils/api/client', () => ({ api: profile }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function authResponse(id: string, user_metadata: Record<string, unknown>) {
  return { data: { user: { id, user_metadata } }, error: null };
}

const dashboard = 'Private dashboard';
const acceptedAt = '2026-07-03T08:15:00.000Z';

function renderGate() {
  return render(<FirstLoginTermsGate>{dashboard}</FirstLoginTermsGate>);
}

async function checkConsents() {
  renderGate();
  const submit = await screen.findByRole('button', { name: /Accept & Continue/ });
  for (const name of [
    /^Terms and Conditions/,
    /^POPIA Consent/,
    /^FAIS Disclosure/,
    /^Electronic Communication Consent/,
  ]) {
    fireEvent.click(screen.getByRole('checkbox', { name }));
  }
  return submit;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.setSystemTime(new Date(acceptedAt));
  currentUser.mockReturnValue({ id: 'client-1' });
  auth.getUser.mockResolvedValue(authResponse('client-1', { mustAcceptTerms: true }));
  auth.updateUser.mockResolvedValue(authResponse('client-1', { mustAcceptTerms: false }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('FirstLoginTermsGate', () => {
  it('withholds the dashboard during the metadata check and skips consent for a returning client', async () => {
    auth.getUser.mockResolvedValue(authResponse('client-1', { mustAcceptTerms: false }));
    renderGate();
    expect(screen.getByText('Loading your account')).toBeTruthy();
    expect(screen.queryByText(dashboard)).toBeNull();
    await screen.findByText(dashboard);
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(auth.updateUser).not.toHaveBeenCalled();
    expect(profile.post).not.toHaveBeenCalled();
  });

  it('keeps the dashboard private after a rejected check and retries before showing consent', async () => {
    auth.getUser.mockRejectedValueOnce(new Error('Metadata unavailable'));
    renderGate();
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(auth.getUser).toHaveBeenCalledOnce();
    expect(screen.queryByText(dashboard)).toBeNull();
    fireEvent.click(retry);
    expect(screen.queryByText(dashboard)).toBeNull();
    await screen.findByRole('button', { name: /Accept & Continue/ });
    expect(auth.getUser).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(dashboard)).toBeNull();
  });

  it.each([
    ['an auth error', { ...authResponse('client-1', {}), error: new Error('Session expired') }],
    ['a missing auth user', { data: { user: null }, error: null }],
    ['a different account', authResponse('another-client', {})],
    ['missing metadata', { data: { user: { id: 'client-1' } }, error: null }],
    ['an invalid metadata array', { data: { user: { id: 'client-1', user_metadata: [] } } }],
    ['an invalid consent flag', authResponse('client-1', { mustAcceptTerms: 'true' })],
  ])(
    'requires a successful retry after %s, including for accounts without a consent flag',
    async (_, failure) => {
      auth.getUser
        .mockResolvedValueOnce(failure)
        .mockResolvedValueOnce(authResponse('client-1', {}));
      renderGate();
      await screen.findByRole('alert');
      expect(screen.queryByText(dashboard)).toBeNull();
      expect(screen.queryByRole('checkbox')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      await screen.findByText(dashboard);
      expect(auth.updateUser).not.toHaveBeenCalled();
    },
  );

  it('withholds content when signed out and rechecks each account before granting access', async () => {
    currentUser.mockReturnValue(null);
    const { rerender } = renderGate();
    expect(screen.queryByText(dashboard)).toBeNull();
    expect(auth.getUser).not.toHaveBeenCalled();
    currentUser.mockReturnValue({ id: 'client-1' });
    auth.getUser.mockResolvedValueOnce(authResponse('client-1', {}));
    rerender(<FirstLoginTermsGate>{dashboard}</FirstLoginTermsGate>);
    await screen.findByText(dashboard);
    currentUser.mockReturnValue({ id: 'client-2' });
    auth.getUser.mockResolvedValueOnce(authResponse('client-2', { mustAcceptTerms: true }));
    rerender(<FirstLoginTermsGate>{dashboard}</FirstLoginTermsGate>);
    expect(screen.queryByText(dashboard)).toBeNull();
    await screen.findByRole('button', { name: /Accept & Continue/ });
  });

  it('ignores a previous account’s late metadata response', async () => {
    const first = Promise.withResolvers<ReturnType<typeof authResponse>>();
    auth.getUser.mockReturnValueOnce(first.promise);
    const { rerender } = renderGate();
    currentUser.mockReturnValue({ id: 'client-2' });
    auth.getUser.mockResolvedValueOnce(authResponse('client-2', { mustAcceptTerms: true }));
    rerender(<FirstLoginTermsGate>{dashboard}</FirstLoginTermsGate>);
    await screen.findByRole('button', { name: /Accept & Continue/ });
    await act(async () => first.resolve(authResponse('client-1', {})));
    expect(screen.queryByText(dashboard)).toBeNull();
    expect(screen.getAllByRole('checkbox')).toHaveLength(4);
  });

  it('clears checked consents when the signed-in client changes', async () => {
    const { rerender } = renderGate();
    await screen.findByRole('button', { name: /Accept & Continue/ });
    for (const box of screen.getAllByRole('checkbox')) fireEvent.click(box);
    currentUser.mockReturnValue({ id: 'client-2' });
    auth.getUser.mockResolvedValueOnce(authResponse('client-2', { mustAcceptTerms: true }));
    rerender(<FirstLoginTermsGate>{dashboard}</FirstLoginTermsGate>);
    const submit = await screen.findByRole<HTMLButtonElement>('button', {
      name: /Accept & Continue/,
    });
    expect(submit.disabled).toBe(true);
    expect(screen.getAllByRole('checkbox', { checked: false })).toHaveLength(4);
  });

  it('requires every consent even if only one is withdrawn', async () => {
    const submit = await checkConsents();
    expect(submit.hasAttribute('disabled')).toBe(false);
    for (const checkbox of screen.getAllByRole('checkbox')) {
      fireEvent.click(checkbox);
      expect(submit.hasAttribute('disabled')).toBe(true);
      fireEvent.click(submit);
      fireEvent.click(checkbox);
    }
    expect(auth.updateUser).not.toHaveBeenCalled();
    expect(screen.queryByText(dashboard)).toBeNull();
  });

  it('does not accept consent for a session that changed while the form was open', async () => {
    const submit = await checkConsents();
    auth.getUser.mockResolvedValueOnce(authResponse('client-2', { mustAcceptTerms: true }));
    fireEvent.click(submit);
    await screen.findByRole('alert');
    expect(auth.updateUser).not.toHaveBeenCalled();
    expect(profile.post).not.toHaveBeenCalled();
    expect(screen.queryByText(dashboard)).toBeNull();
  });

  it.each([
    ['a different user', authResponse('client-2', { mustAcceptTerms: false })],
    ['unconfirmed acceptance', authResponse('client-1', { mustAcceptTerms: true })],
  ])('keeps consent pending when the saved metadata shows %s', async (_, result) => {
    auth.updateUser.mockResolvedValueOnce(result);
    fireEvent.click(await checkConsents());
    await screen.findByRole('alert');
    expect(profile.post).not.toHaveBeenCalled();
    expect(refreshUser).not.toHaveBeenCalled();
    expect(screen.queryByText(dashboard)).toBeNull();
  });

  it('saves metadata once before recording consent alongside the existing client profile', async () => {
    const save = Promise.withResolvers<ReturnType<typeof authResponse>>();
    auth.updateUser.mockReturnValueOnce(save.promise);
    const submit = await checkConsents();
    fireEvent.click(submit);
    const saving = screen.getByRole('button', { name: /Saving/ });
    expect(saving.hasAttribute('disabled')).toBe(true);
    fireEvent.click(saving);
    await waitFor(() => expect(auth.updateUser).toHaveBeenCalledOnce());
    expect(auth.updateUser).toHaveBeenCalledExactlyOnceWith({
      data: { mustAcceptTerms: false, termsAcceptedAt: acceptedAt, termsAcceptedVersion: '1.0' },
    });
    expect(profile.get).not.toHaveBeenCalled();
    expect(screen.queryByText(dashboard)).toBeNull();

    save.resolve(authResponse('client-1', { mustAcceptTerms: false }));
    await screen.findByText(dashboard);
    expect(profile.get).not.toHaveBeenCalled();
    expect(profile.post).toHaveBeenCalledExactlyOnceWith(
      '/profile/personal-info',
      {
        key: 'user_profile:client-1:personal_info',
        mode: 'merge',
        data: {
          _termsConsent: {
            termsAccepted: true,
            popiaConsent: true,
            faisAcknowledged: true,
            disclosureAcknowledged: true,
            acceptedAt,
            acceptedVersion: '1.0',
          },
        },
      },
      { retryTransientFailures: true },
    );
    expect(refreshUser).toHaveBeenCalledOnce();
  });

  it('keeps the gate closed on metadata failure and lets the client retry without rechecking', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    auth.updateUser.mockResolvedValueOnce({ error: new Error('Consent not saved') });
    const submit = await checkConsents();
    fireEvent.click(submit);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Consent not saved'));
    expect(screen.queryByText(dashboard)).toBeNull();
    expect(profile.post).not.toHaveBeenCalled();
    expect(refreshUser).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: /Accept & Continue/ }));
    await screen.findByText(dashboard);
    expect(auth.updateUser).toHaveBeenCalledTimes(2);
    expect(profile.post).toHaveBeenCalledOnce();
  });

  it('honours saved metadata if the profile patch fails', async () => {
    profile.post.mockRejectedValueOnce(new Error('Profile unavailable'));
    fireEvent.click(await checkConsents());
    await screen.findByText(dashboard);
    expect(profile.post).toHaveBeenCalledOnce();
    expect(refreshUser).toHaveBeenCalledOnce();
    expect(toast.error).not.toHaveBeenCalled();
  });
});
