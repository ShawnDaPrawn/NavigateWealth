import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { LinkedInConnector } from '../LinkedInConnector';

const api = vi.hoisted(() => ({
  getStatus: vi.fn(),
  getAuthUrl: vi.fn(),
  disconnect: vi.fn(),
  shareText: vi.fn(),
  shareArticle: vi.fn(),
  shareImage: vi.fn(),
}));
vi.mock('../../api', () => ({ linkedinApi: api }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const enter = (name: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
const share = 'Publish to LinkedIn';
const connected = { success: true, data: { connected: true } };
const scroll = HTMLElement.prototype.scrollIntoView;
beforeEach(() => {
  vi.resetAllMocks();
  api.getStatus.mockResolvedValue(connected);
  HTMLElement.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  HTMLElement.prototype.scrollIntoView = scroll;
});

it('distinguishes a failed status check from a disconnected account and retries', async () => {
  const changed = vi.fn();
  api.getStatus
    .mockResolvedValueOnce({ success: false, error: 'Try later' })
    .mockResolvedValueOnce({ success: true, data: { connected: false } });
  render(<LinkedInConnector onStatusChange={changed} />);
  expect(screen.getByLabelText('Checking LinkedIn connection')).toBeTruthy();
  await screen.findByRole('alert');
  expect(changed).not.toHaveBeenCalled();
  click('Show details');
  expect(screen.getByText('Try later')).toBeTruthy();
  click('Try again');
  await screen.findByText('Not Connected');
  expect(changed).toHaveBeenCalledExactlyOnceWith(false);
  api.getAuthUrl.mockResolvedValueOnce({ success: false, error: 'Connect unavailable' });
  click('Connect with LinkedIn');
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Connect unavailable'));
  expect(api.getAuthUrl).toHaveBeenCalledWith(window.location.origin + '/auth/linkedin/callback');
  expect(button('Connect with LinkedIn').hasAttribute('disabled')).toBe(false);
});

it.each([
  [14, 'Expires in 14d', null],
  [7, 'Expires in 7d — renew soon', 'expires in 7 days.'],
  [1, 'Expires in 1d — renew soon', 'expires in 1 day.'],
  [-2, 'Token expired', 'has expired.'],
] as const)('shows expiry and renewal status at %i days', async (days, label, warning) => {
  const expiresAt = new Date(Date.now() + days * 86400000).toISOString();
  const profileName = 'Example Tester';
  api.getStatus.mockResolvedValueOnce({
    success: true,
    data: { connected: true, profileName, expiresAt, connectedAt: '2025-01-10' },
  });
  render(<LinkedInConnector />);
  expect(await screen.findByText(label)).toBeTruthy();
  expect(screen.getByText(profileName)).toBeTruthy();
  const notice = screen.queryByText(/Your LinkedIn access token/);
  if (warning) expect(notice?.textContent).toContain(warning);
  else expect(notice).toBeNull();
});

it('keeps the connected profile until a disconnect succeeds', async () => {
  const changed = vi.fn();
  api.disconnect
    .mockResolvedValueOnce({ success: false, error: 'Unavailable' })
    .mockResolvedValueOnce({ success: true });
  render(<LinkedInConnector onStatusChange={changed} />);
  await screen.findByText('LinkedIn User');
  expect(screen.getByText('Expires Unknown')).toBeTruthy();
  fireEvent.click(screen.getByTitle('Disconnect LinkedIn'));
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Unavailable'));
  expect(changed).toHaveBeenCalledExactlyOnceWith(true);
  fireEvent.click(screen.getByTitle('Disconnect LinkedIn'));
  await screen.findByText('Not Connected');
  expect(changed).toHaveBeenLastCalledWith(false);
  expect(screen.queryByText('Share')).toBeNull();
});

async function compose() {
  render(<LinkedInConnector />);
  fireEvent.click(await screen.findByText('Share'));
}

it('blocks blank and oversized posts and retains a rejected draft for retry', async () => {
  await compose();
  enter(/Post Text/, '  ');
  expect(button(share).hasAttribute('disabled')).toBe(true);
  enter(/Post Text/, 'a'.repeat(3001));
  expect(button(share).hasAttribute('disabled')).toBe(true);
  const draft = 'a'.repeat(3000);
  enter(/Post Text/, draft);
  api.shareText
    .mockResolvedValueOnce({ success: false, error: 'Limit reached' })
    .mockResolvedValueOnce({ success: true });
  click(share);
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Limit reached'));
  expect(screen.getByDisplayValue(draft)).toBeTruthy();
  click(share);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(api.shareText).toHaveBeenCalledTimes(2);
  expect(api.shareText).toHaveBeenLastCalledWith(draft, 'PUBLIC');
});

it.each([
  ['Article / URL', 'URL', 'Description', 'article', api.shareArticle],
  ['Image', 'Image URL', 'Alt Text', 'image', api.shareImage],
] as const)(
  'requires a URL for %s and clears the audience and draft only after publishing',
  async (type, label, description, kind, send) => {
    await compose();
    click(type);
    enter(/Post Text/, 'Budget');
    click(share);
    expect(toast.error).toHaveBeenCalledWith(label + ' is required for ' + kind + ' shares');
    expect(send).not.toHaveBeenCalled();
    const url = 'https://example.test/item';
    enter(/URL/, url);
    enter(/Title/, 'Planning');
    enter(new RegExp(description), 'Monthly budget');
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
    fireEvent.keyDown(screen.getByRole('option', { name: 'Connections Only' }), { key: 'Enter' });
    const pending = Promise.withResolvers<{ success: true }>();
    send.mockReturnValueOnce(pending.promise);
    click(share);
    expect(send).toHaveBeenCalledExactlyOnceWith(
      'Budget',
      url,
      'Planning',
      'Monthly budget',
      'CONNECTIONS',
    );
    expect(button('Publishing').hasAttribute('disabled')).toBe(true);
    expect(button('Cancel').hasAttribute('disabled')).toBe(true);
    pending.resolve({ success: true });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    click('Share');
    expect((screen.getByLabelText(/Post Text/) as HTMLTextAreaElement).value).toBe('');
    expect(screen.queryByLabelText(/URL/)).toBeNull();
    expect(screen.getByRole('combobox').textContent).toContain('Public');
    click('Cancel');
    expect(send).toHaveBeenCalledOnce();
  },
);
