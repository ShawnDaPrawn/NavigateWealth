import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, asksBeforeClosing, fireEvent, render, screen, waitFor, within } from '@/test/utils';
import { DataRouter } from '@/test/DataRouter';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ComponentProps, ReactNode } from 'react';
import { PostComposer } from '../PostComposer';
import type { SocialProfile } from '../types';

// The picker mounts with the composer, even before the dialog opens.
const list = vi.hoisted(() => vi.fn().mockResolvedValue([]));
vi.mock('../api', () => ({
  channelAssetsApi: { list },
}));

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={client}>
      <DataRouter>{children}</DataRouter>
    </QueryClientProvider>
  );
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

function setup(
  selected: string[] = [],
  initial: Partial<ComponentProps<typeof PostComposer>> = {},
) {
  const onSubmit = vi.fn().mockResolvedValue({ created: [{ channelId: 'li' }], failed: [] });
  const onProfilesChange = vi.fn();
  const props = { profiles, selectedProfiles: selected, onProfilesChange, onSubmit, ...initial };
  const view = render(<PostComposer {...props} />, { wrapper });
  return { onSubmit, onProfilesChange, view, props };
}

beforeEach(() => vi.clearAllMocks());

describe('PostComposer', () => {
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

  it('publishes immediately to the selected LinkedIn channel', async () => {
    const { onSubmit } = setup(['li']);
    fireEvent.change(screen.getByLabelText('Post text'), { target: { value: 'Short' } });
    fireEvent.click(screen.getByText('Publish now'));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ mode: 'now' }), []),
    );
  });
});

const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

it('reports channel additions and removals without replacing other selections', () => {
  const { onProfilesChange } = setup(['li']);
  fireEvent.click(screen.getByRole('checkbox', { name: /instagram/ }));
  expect(onProfilesChange).toHaveBeenLastCalledWith(['li', 'ig']);
  fireEvent.click(screen.getByRole('checkbox', { name: /linkedin/ }));
  expect(onProfilesChange).toHaveBeenLastCalledWith([]);
});

it('keeps the edited draft after partial delivery and submits library IDs separately', async () => {
  list.mockResolvedValueOnce([
    {
      id: 'photo',
      storage_path: 'public/road.jpg',
      url: 'https://cdn.test/road.jpg',
      file_name: 'road.jpg',
      byte_size: 200,
      media_type: 'image',
    },
  ]);
  const { onSubmit } = setup(['li', 'ig']);
  onSubmit.mockResolvedValueOnce({ created: [{ channelId: 'li' }], failed: [{ channelId: 'ig' }] });
  change('Post text', 'Investment roadmap');
  fireEvent.click(screen.getByText('Choose an image'));
  fireEvent.click(await screen.findByLabelText('Select road.jpg'));
  fireEvent.click(screen.getByText('Add 1 image'));
  change('Alt text for road.jpg', 'Road at sunrise');
  change('Link URL', 'https://example.test/savings');
  change('Link title', ' Savings guide ');
  change('UTM source', 'newsletter');
  change('UTM medium', 'email');
  change('UTM campaign', 'education');
  fireEvent.click(screen.getByText('Add UTM'));
  await act(async () => {
    fireEvent.click(screen.getByText('Publish now'));
  });
  expect(onSubmit).toHaveBeenCalledWith(
    {
      channelIds: ['li', 'ig'],
      text: 'Investment roadmap',
      mode: 'now',
      images: [{ url: 'https://cdn.test/road.jpg', altText: 'Road at sunrise' }],
      link: {
        title: 'Savings guide',
        url: 'https://example.test/savings?utm_source=newsletter&utm_medium=email&utm_campaign=education',
      },
    },
    ['photo'],
  );
  expect(screen.getByDisplayValue('Investment roadmap')).toBeTruthy();
  fireEvent.click(screen.getByText('Preview'));
  const preview = within(screen.getByRole('dialog'));
  expect(preview.getByText('Savings guide')).toBeTruthy();
  expect(preview.getByAltText('Road at sunrise')).toBeTruthy();
  fireEvent.click(preview.getByRole('button', { name: 'Close' }));
  fireEvent.click(screen.getByLabelText('Remove road.jpg'));
  expect(screen.getByText('Instagram posts need an image.')).toBeTruthy();
});

it('merges generated media by ID and saves private paths instead of signed previews', async () => {
  const image = {
    id: 'a',
    filename: 'cover.png',
    type: 'image' as const,
    size: 10,
    url: '/preview',
    storagePath: 'private/a',
  };
  const { view, props, onSubmit } = setup(['li'], {
    initialContent: 'Save early',
    initialHashtags: ['plan', '#save'],
    initialMedia: [image],
  });
  view.rerender(<PostComposer {...props} initialMedia={[{ ...image }]} />);
  expect(screen.getAllByAltText('cover.png')).toHaveLength(1);
  fireEvent.click(screen.getByText('Save as Buffer draft'));
  await waitFor(() =>
    expect(onSubmit).toHaveBeenCalledWith(
      {
        channelIds: ['li'],
        mode: 'draft',
        text: 'Save early\n\n#plan #save',
        images: [{ storagePath: 'private/a', altText: 'cover.png' }],
      },
      [],
    ),
  );
});

it('counts the appended X link in the limit and previews it once', () => {
  const { onSubmit } = setup(['off'], {
    profiles: [{ ...profiles[2], isConnected: true }],
    initialContent: 'a'.repeat(257),
  });
  change('Link URL', 'https://example.test/read');
  expect(screen.getByText('x 281/280')).toBeTruthy();
  fireEvent.click(screen.getByText('Publish now'));
  expect(onSubmit).not.toHaveBeenCalled();
  change('Post text', 'Read more');
  fireEvent.click(screen.getByText('Preview'));
  expect(screen.getByRole('tabpanel').textContent).toBe('Read more\nhttps://example.test/read');
});

it('asks before a post is left that Buffer does not have on every channel', async () => {
  const onSent = vi.fn();
  const { onSubmit } = setup(['li'], { onSent });
  const text = () => screen.getByLabelText('Post text') as HTMLTextAreaElement;
  const publish = () =>
    act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Publish now' })));
  expect(asksBeforeClosing()).toBe(false);
  fireEvent.change(text(), { target: { value: 'Three numbers worth knowing' } });
  expect(asksBeforeClosing()).toBe(true);

  onSubmit.mockResolvedValueOnce({
    created: [{ channelId: 'li' }],
    failed: [{ channelId: 'ig', error: 'Instagram said no' }],
  });
  await publish();
  expect(asksBeforeClosing()).toBe(true);
  expect(onSent).not.toHaveBeenCalled();

  await publish();
  expect(text().value).toBe('');
  expect(asksBeforeClosing()).toBe(false);
  expect(onSent).toHaveBeenCalledTimes(1);
});
