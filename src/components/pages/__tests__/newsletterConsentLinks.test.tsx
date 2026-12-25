import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { NewsletterConfirmPage } from '../NewsletterConfirmPage';
import { NewsletterUnsubscribePage } from '../NewsletterUnsubscribePage';

const get = vi.hoisted(() => vi.fn());
vi.mock('../../../utils/api/client', () => ({ api: { get } }));
vi.mock('../../../utils/supabase/info', () => ({ projectId: 'test', publicAnonKey: 'anon' }));

const address = 'reader%2Bissues%40example.org';
const link = '/?token=opt-in&email=' + address;

function visit(page: React.ReactElement, url: string) {
  render(<MemoryRouter initialEntries={[url]}>{page}</MemoryRouter>);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  get.mockReset();
});

it.each(['/?token=t', '/?email=' + address])(
  'refuses an incomplete confirmation link %s locally',
  (url) => {
    vi.stubGlobal('fetch', vi.fn());
    visit(<NewsletterConfirmPage />, url);
    expect(screen.getByText(/Invalid confirmation link/)).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  },
);

it.each([
  [true, {}, /Thank you for confirming/],
  [true, { alreadyConfirmed: true }, /already confirmed. You're all set/],
  [false, { error: 'Confirmation link expired' }, /Please subscribe again/],
  [false, { error: 'Invalid code' }, /Invalid code/],
  [false, {}, /Failed to confirm subscription/],
] as const)('renders the opt-in response %j %j', async (ok, data, message) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok, json: async () => data }));
  visit(<NewsletterConfirmPage />, link);
  expect(screen.getByText('Confirming Your Subscription')).toBeTruthy();
  expect(await screen.findByText(message)).toBeTruthy();
  expect(fetch).toHaveBeenCalledWith(
    expect.stringContaining('/newsletter/confirm?token=opt-in&email=' + address),
    { method: 'GET', headers: { Authorization: 'Bearer anon' } },
  );
  expect(Boolean(screen.queryByText('Explore Resources'))).toBe(ok);
});

it.each([true, false])(
  'requires a deliberate click to unsubscribe, missing subscription %s',
  async (notFound) => {
    get.mockResolvedValue({ notFound });
    visit(<NewsletterUnsubscribePage />, link);
    expect(screen.getByText('reader+issues@example.org')).toBeTruthy();
    expect(get).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Unsubscribe' }));
    expect(screen.getByText('Processing Unsubscribe')).toBeTruthy();
    expect(
      await screen.findByText(notFound ? /Subscription not found/ : 'Unsubscribed Successfully'),
    ).toBeTruthy();
    expect(get).toHaveBeenCalledExactlyOnceWith('/newsletter/unsubscribe?email=' + address);
  },
);

it('disables unsubscribe without an email', () => {
  visit(<NewsletterUnsubscribePage />, '/');
  expect(screen.getByRole('button', { name: 'Unsubscribe' }).hasAttribute('disabled')).toBe(true);
  expect(get).not.toHaveBeenCalled();
});
