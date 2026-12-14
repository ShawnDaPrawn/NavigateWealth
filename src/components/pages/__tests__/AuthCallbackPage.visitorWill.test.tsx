/**
 * Confirming a new account from the email link: someone who answered the will
 * questionnaire on this device before they had an account goes back to it,
 * where the answers are taken over. Anyone else goes where they went before.
 *
 * Run: npx vitest run src/components/pages/__tests__/AuthCallbackPage.visitorWill.test.tsx
 */
import { cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { emptyWorking } from '../../../shared/wills/questionnaire/working';
import { saveVisitorWill, VISITOR_WILL_PATH } from '../../../utils/wills/visitorWill';

const auth = {
  exchangeCodeForSession: vi.fn(),
  setSession: vi.fn(),
  getSession: vi.fn(),
};
const navigate = vi.fn();

vi.mock('../../../utils/supabase/client', () => ({
  getSupabaseClient: () => ({ auth }),
}));
vi.mock('react-router', async (original) => ({
  ...(await original<typeof import('react-router')>()),
  useNavigate: () => navigate,
}));

import AuthCallbackPage from '../AuthCallbackPage';

const SESSION = { user: { email: 'new@example.com', user_metadata: {} } };
const TO_THE_WILL = `${VISITOR_WILL_PATH}?step=review`;
const realLocation = window.location;
let sentTo = '';

/** Opens the callback page as the email link would, and lets its redirect run. */
async function arrive(search: string, hash = '') {
  sentTo = '';
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: {
      ...realLocation,
      search,
      hash,
      get href() {
        return sentTo || `https://example.com/auth/callback${search}${hash}`;
      },
      set href(next: string) {
        sentTo = next;
      },
    },
  });
  render(
    <MemoryRouter>
      <AuthCallbackPage />
    </MemoryRouter>,
  );
  await vi.waitFor(() => expect(sentTo || navigate.mock.calls.length).toBeTruthy(), {
    timeout: 4000,
  });
}

function answeredOnThisDevice() {
  const working = emptyWorking();
  working.testator.fullName = 'Visitor Answer';
  saveVisitorWill(working);
}

beforeEach(() => {
  auth.exchangeCodeForSession.mockResolvedValue({ data: { session: SESSION }, error: null });
  auth.setSession.mockResolvedValue({ data: { session: SESSION }, error: null });
  auth.getSession.mockResolvedValue({ data: { session: SESSION } });
});
afterEach(() => {
  cleanup();
  Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
  window.localStorage.clear();
  vi.clearAllMocks();
});

describe('confirming a new account', () => {
  it('goes back to the will when it was answered on this device (code link)', async () => {
    answeredOnThisDevice();
    await arrive('?code=abc');
    expect(sentTo).toBe(TO_THE_WILL);
  });

  it('goes back to the will when it was answered on this device (token link)', async () => {
    answeredOnThisDevice();
    await arrive('', '#access_token=a&refresh_token=b&type=signup');
    expect(sentTo).toBe(TO_THE_WILL);
  });

  it('goes back to the will when it was answered on this device (verified link)', async () => {
    answeredOnThisDevice();
    await arrive('', '#token_hash=t&type=signup');
    expect(sentTo).toBe(TO_THE_WILL);
  });

  it('goes to the application as before when nothing was answered here', async () => {
    await arrive('?code=abc');
    expect(sentTo).toBe('/application');
  });

  it('still sends an invited person to set a password, answers or not', async () => {
    answeredOnThisDevice();
    await arrive('?code=abc&type=invite');
    expect(navigate).toHaveBeenCalledWith('/reset-password', expect.anything());
    expect(sentTo).toBe('');
  });
});
