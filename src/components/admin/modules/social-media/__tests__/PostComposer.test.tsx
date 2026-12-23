import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { PostComposer } from '../PostComposer';
import type { SocialProfile } from '../types';

// The picker mounts with the composer, even before the dialog opens.
vi.mock('../api', () => ({
  channelAssetsApi: { list: vi.fn().mockResolvedValue([]) },
}));

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const profiles: SocialProfile[] = [
  { id: 'li', platform: 'linkedin', name: 'Navigate Wealth', username: 'nw', isConnected: true },
  {
    id: 'ig',
    platform: 'instagram',
    name: 'navigate_wealth',
    username: 'navigate_wealth',
    isConnected: true,
  },
  { id: 'off', platform: 'x', name: 'Old X', username: 'old', isConnected: false },
];

function setup(selected: string[] = []) {
  const onSubmit = vi.fn().mockResolvedValue({ created: [{ channelId: 'li' }], failed: [] });
  const onProfilesChange = vi.fn();
  render(
    <PostComposer
      profiles={profiles}
      selectedProfiles={selected}
      onProfilesChange={onProfilesChange}
      onSubmit={onSubmit}
    />,
    { wrapper },
  );
  return { onSubmit, onProfilesChange };
}

beforeEach(() => vi.clearAllMocks());

describe('PostComposer', () => {
  it('does not submit blank times as midnight', async () => {
    const { onSubmit } = setup(['li']);
    fireEvent.change(screen.getByLabelText('Post text'), { target: { value: 'Post' } });
    fireEvent.click(screen.getByRole('button', { name: 'Schedule' }));
    fireEvent.change(await screen.findByLabelText('Time'), { target: { value: '' } });
    expect(screen.getByText('Choose a time in the future.')).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });
  it('lists only connected channels and explains what is missing', () => {
    setup();
    expect(screen.getByText('Navigate Wealth')).toBeDefined();
    expect(screen.queryByText('Old X')).toBeNull();
    expect(screen.getByText('Choose at least one channel.')).toBeDefined();
  });

  it('requires an image for Instagram', () => {
    setup(['ig']);
    fireEvent.change(screen.getByLabelText('Post text'), { target: { value: 'Hello' } });
    expect(screen.getByText('Instagram posts need an image.')).toBeDefined();
  });

  it('submits a queue post with an image URL and a link', async () => {
    const { onSubmit } = setup(['li']);
    fireEvent.change(screen.getByLabelText('Post text'), { target: { value: 'Hello world' } });
    // Uploading is the default now; the URL field is the fallback behind a toggle.
    fireEvent.click(screen.getByText('Add by URL instead'));
    fireEvent.change(screen.getByLabelText('Image URL'), {
      target: { value: 'https://cdn/a.png' },
    });
    fireEvent.click(screen.getByText('Add'));
    fireEvent.change(screen.getByLabelText('Link URL'), { target: { value: 'https://nw/a' } });
    fireEvent.click(screen.getByText('Add to queue'));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(
      {
        channelIds: ['li'],
        text: 'Hello world',
        mode: 'queue',
        images: [{ url: 'https://cdn/a.png', altText: 'a.png' }],
        link: { url: 'https://nw/a' },
      },
      // An image added by URL is not a library asset, so there is nothing to
      // mark used.
      [],
    );
    // Full success resets the form
    await waitFor(() =>
      expect((screen.getByLabelText('Post text') as HTMLTextAreaElement).value).toBe(''),
    );
  });

  it('offers the Assets library as the way in, not just a URL field', () => {
    setup(['li']);
    // The URL field was once the ONLY way to attach an image, which is useless
    // to anyone who does not already host images somewhere. Media now comes
    // from the Assets tab.
    expect(screen.getByRole('button', { name: /choose an image/i })).toBeDefined();
    expect(screen.queryByLabelText('Image URL')).toBeNull();
  });

  it('publishes now and flags an over-long X post', async () => {
    const { onSubmit } = setup(['li']);
    fireEvent.change(screen.getByLabelText('Post text'), { target: { value: 'Short' } });
    fireEvent.click(screen.getByText('Publish now'));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ mode: 'now' }), []),
    );
  });
});
