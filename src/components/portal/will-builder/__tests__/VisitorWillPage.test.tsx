/**
 * The will questionnaire on the Get a Quote page: a visitor answers on their
 * device and is asked to sign in at the end; someone signed in is sent to
 * the portal, or answers on their account if they cannot open it yet.
 *
 * Run: npx vitest run src/components/portal/will-builder/__tests__/VisitorWillPage.test.tsx
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { QUOTE_GATEWAY_SESSION_KEY } from '../../../pages/quote/gatewaySession';
import { VISITOR_WILL_KEY, loadVisitorWill } from '../../../../utils/wills/visitorWill';

const status = vi.fn();
const savedAnswers = vi.fn();
const saveAnswers = vi.fn();
const list = vi.fn();
const auth = vi.fn();

vi.mock('../../../auth/AuthContext', () => ({ useAuth: () => auth() }));
vi.mock('../../../../utils/api/client', () => ({
  api: { get: () => Promise.resolve({ data: { firstName: 'Profile', lastName: 'Name' } }) },
}));
vi.mock('../../../../utils/wills/willsApi', async (original) => ({
  ...(await original<typeof import('../../../../utils/wills/willsApi')>()),
  willsApi: {
    status: () => status(),
    savedAnswers: () => savedAnswers(),
    saveAnswers: (working: unknown) => saveAnswers(working),
    list: () => list(),
  },
}));

import { LOG_IN_HREF, SIGN_UP_HREF, VisitorWillPage } from '../VisitorWillPage';

function Where() {
  const location = useLocation();
  return <output data-testid="where">{`${location.pathname}${location.search}`}</output>;
}

function open(at = '/get-quote/estate-planning/will') {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route path="/get-quote/estate-planning/will" element={<VisitorWillPage />} />
        <Route path="/dashboard/estate-planning/will" element={<p>The portal</p>} />
      </Routes>
      <Where />
    </MemoryRouter>,
  );
}

const nameField = () => screen.getByLabelText(/full name/i) as HTMLInputElement;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  auth.mockReturnValue({ user: null, isAuthenticated: false, isLoading: false });
  status.mockResolvedValue({ enabled: true });
  savedAnswers.mockResolvedValue({ answers: null, updatedAt: null });
  saveAnswers.mockResolvedValue({ updatedAt: '2026-12-13T08:00:00Z' });
  list.mockResolvedValue({ wills: [] });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe('VisitorWillPage, for a visitor', () => {
  it('names the browser tab, and stays out of search', async () => {
    document.title = 'The page before';
    open();
    await waitFor(() => expect(document.title).toBe('Draft Your Will | Navigate Wealth'));
    const robots = document.querySelector('meta[name="robots"]');
    expect(robots?.getAttribute('content')).toBe('noindex, follow');
  });

  it('opens on the name given on the quote page, and keeps answers on the device only', async () => {
    window.sessionStorage.setItem(
      QUOTE_GATEWAY_SESSION_KEY,
      JSON.stringify({ firstName: 'Thandi ', lastName: 'Mokoena' }),
    );
    open();
    await screen.findByRole('heading', { level: 2 });
    expect(nameField().value).toBe('Thandi Mokoena');

    fireEvent.change(nameField(), { target: { value: 'Thandi N Mokoena' } });
    expect(loadVisitorWill()?.testator.fullName).toBe('Thandi N Mokoena');
    expect(screen.getAllByText('Your answers are kept on this device').length).toBeGreaterThan(0);
    expect(savedAnswers).not.toHaveBeenCalled();
    expect(saveAnswers).not.toHaveBeenCalled();
  });

  it('opens with nothing when the quote page kept nothing usable', async () => {
    window.sessionStorage.setItem(QUOTE_GATEWAY_SESSION_KEY, 'null');
    open();
    await screen.findByRole('heading', { level: 2 });
    expect(nameField().value).toBe('');
  });

  it('ends by asking the visitor to create an account or log in, and drafts nothing', async () => {
    open('/get-quote/estate-planning/will?step=review');
    await screen.findByRole('heading', { name: 'Have your will drafted' });
    expect(screen.getByRole('link', { name: /Create an account/ }).getAttribute('href')).toBe(
      SIGN_UP_HREF,
    );
    expect(screen.getByRole('link', { name: /Log in/ }).getAttribute('href')).toBe(LOG_IN_HREF);
    expect(LOG_IN_HREF).toBe(
      '/login?returnUrl=%2Fget-quote%2Festate-planning%2Fwill%3Fstep%3Dreview',
    );
    expect(screen.queryByRole('button', { name: /Draft my will/ })).toBeNull();
    expect(list).not.toHaveBeenCalled();
  });

  it('does not promise to bring along answers this device could not keep', async () => {
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    open();
    await screen.findByRole('heading', { level: 2 });
    fireEvent.change(nameField(), { target: { value: 'Thandi Mokoena' } });
    fireEvent.click(screen.getAllByRole('button', { name: /Review/ })[0]);

    expect((await screen.findByRole('alert')).textContent).toMatch(/could not be kept/);
    expect(screen.queryByText(/Your answers come with you/)).toBeNull();
    expect(screen.queryByRole('link', { name: /Create an account/ })).toBeNull();

    full.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByRole('link', { name: /Create an account/ });
    expect(loadVisitorWill()?.testator.fullName).toBe('Thandi Mokoena');
  });

  it('forgets the answers on the device after a second ask', async () => {
    open();
    await screen.findByRole('heading', { level: 2 });
    fireEvent.change(nameField(), { target: { value: 'Thandi Mokoena' } });
    expect(window.localStorage.getItem(VISITOR_WILL_KEY)).not.toBeNull();
    cleanup();

    open('/get-quote/estate-planning/will?step=review');
    await screen.findByRole('heading', { name: 'Have your will drafted' });
    fireEvent.click(screen.getByRole('button', { name: 'Forget my answers on this device' }));
    expect(window.localStorage.getItem(VISITOR_WILL_KEY)).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Forget my answers on this device' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove my answers' }));
    await waitFor(() => expect(window.localStorage.getItem(VISITOR_WILL_KEY)).toBeNull());
  });

  it('says the builder is not available while it is off', async () => {
    status.mockResolvedValue({ enabled: false });
    open();
    expect(await screen.findByText('The will builder is not available yet')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to estate planning' }).getAttribute('href')).toBe(
      '/get-quote/estate-planning/contact',
    );
  });
});

describe('VisitorWillPage, signed in', () => {
  it('sends a client who can open the portal there, at the same step', async () => {
    auth.mockReturnValue({
      user: { id: 'user-1', role: 'client', accountStatus: 'approved' },
      isAuthenticated: true,
      isLoading: false,
    });
    open('/get-quote/estate-planning/will?step=review');
    expect(await screen.findByText('The portal')).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe(
      '/dashboard/estate-planning/will?step=review',
    );
  });

  it('sends an admin to the portal too', async () => {
    auth.mockReturnValue({
      user: { id: 'admin-1', role: 'super_admin' },
      isAuthenticated: true,
      isLoading: false,
    });
    open();
    expect(await screen.findByText('The portal')).toBeTruthy();
  });

  it('lets someone who cannot open the portal yet answer on their account, bringing the device answers over', async () => {
    auth.mockReturnValue({
      user: { id: 'user-2', role: 'client', accountStatus: 'no_application' },
      isAuthenticated: true,
      isLoading: false,
    });
    window.localStorage.setItem(
      VISITOR_WILL_KEY,
      JSON.stringify({ savedAt: Date.now(), working: { testator: { fullName: 'Device Name' } } }),
    );
    open();
    await screen.findByRole('heading', { level: 2 });
    expect(nameField().value).toBe('Device Name');
    await waitFor(() =>
      expect(saveAnswers).toHaveBeenCalledWith(
        expect.objectContaining({ testator: expect.objectContaining({ fullName: 'Device Name' }) }),
      ),
    );
    expect(status).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: /Home/ }).getAttribute('href')).toBe('/');
  });

  it('waits while the sign-in is being read', () => {
    auth.mockReturnValue({ user: null, isAuthenticated: false, isLoading: true });
    open();
    expect(status).not.toHaveBeenCalled();
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
  });
});

describe('VisitorWillPage, where the page opens', () => {
  it('opens at the top, and moves to the step only when the step changes', async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    open();
    await screen.findByRole('heading', { level: 2 });
    expect(scrolled).not.toHaveBeenCalled();
    expect(document.activeElement?.tagName).not.toBe('H2');

    fireEvent.click(screen.getByRole('button', { name: /All steps/ }));
    fireEvent.click(screen.getAllByRole('button', { name: /Review/ }).at(-1)!);
    await screen.findByRole('heading', { name: 'Have your will drafted' });
    expect(scrolled).toHaveBeenCalled();
    expect(document.activeElement?.tagName).toBe('H2');
  });

  it('draws no focus box round the step heading it moves to', async () => {
    open();
    const heading = await screen.findByRole('heading', { level: 2 });
    // The public site outlines anything focused; the heading is focused only
    // to move a screen reader, so it opts out.
    expect(heading.className).toContain('focus-visible:outline-none');
  });
});
