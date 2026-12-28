import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PostCalendar } from '../PostCalendar';
import type { SocialPost, SocialProfile } from '../types';

const scheduled: SocialPost = {
  id: 'post-1',
  profiles: ['c1'],
  channelId: 'c1',
  platform: 'linkedin',
  body: 'Scheduled post content here.',
  media: [],
  status: 'scheduled',
  scheduledAt: new Date(2026, 5, 15, 9, 0, 0),
  createdBy: 'api',
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-01'),
  retryCount: 0,
};

const profiles: SocialProfile[] = [
  { id: 'c1', platform: 'linkedin', name: 'Navigate Wealth', username: 'nw', isConnected: true },
];

const baseProps = {
  posts: [scheduled],
  profiles,
  selectedDate: new Date(2026, 5, 15),
  onDateChange: vi.fn(),
  onPostDelete: vi.fn(),
  onCreatePost: vi.fn(),
  viewMode: 'week' as const,
  onViewModeChange: vi.fn(),
};

describe('PostCalendar', () => {
  it('renders the week with the channel name and status on the chip', () => {
    render(<PostCalendar {...baseProps} />);
    expect(screen.getByText('Navigate Wealth')).toBeDefined();
    expect(screen.getByText('Scheduled')).toBeDefined();
    expect(screen.getByText('Scheduled post content here.')).toBeDefined();
  });

  it('opens the detail dialog and asks for confirmation before deleting in Buffer', async () => {
    render(<PostCalendar {...baseProps} />);
    fireEvent.click(screen.getByText('Scheduled post content here.'));
    expect(await screen.findByText('Post in Buffer')).toBeDefined();
    fireEvent.click(screen.getByText('Delete in Buffer'));
    expect(await screen.findByText('Delete this post in Buffer?')).toBeDefined();
    fireEvent.click(screen.getByText('Delete'));
    expect(baseProps.onPostDelete).toHaveBeenCalledWith('post-1');
  });

  it('chooses a day by its head, and says which one is chosen', () => {
    render(<PostCalendar {...baseProps} posts={[]} />);
    const day = (name: RegExp) => screen.getByRole('button', { name });
    // The week of Monday 15 June 2026.
    expect(day(/^Mon,? 15$/).getAttribute('aria-pressed')).toBe('true');
    expect(day(/^Thu,? 18$/).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(day(/^Thu,? 18$/));
    expect(baseProps.onDateChange).toHaveBeenCalledWith(new Date(2026, 5, 18));
  });

  it('opens a post of the day view with the keyboard', async () => {
    render(<PostCalendar {...baseProps} viewMode="day" />);
    const card = screen.getByText('Scheduled post content here.').closest('[role="button"]')!;
    fireEvent.keyDown(card, { key: 'Enter' });
    expect(await screen.findByText('Post in Buffer')).toBeDefined();
  });

  it('routes the empty day view to Compose', () => {
    render(<PostCalendar {...baseProps} posts={[]} viewMode="day" />);
    expect(screen.getByText('Nothing queued for this day')).toBeDefined();
    const composeButtons = screen.getAllByRole('button', { name: /Compose/ });
    fireEvent.click(composeButtons[composeButtons.length - 1]);
    expect(baseProps.onCreatePost).toHaveBeenCalled();
  });

  it('renders the month view with the selected day’s posts beside it', () => {
    render(<PostCalendar {...baseProps} viewMode="month" />);
    expect(screen.getByText('Scheduled post content here.')).toBeDefined();
    render(<PostCalendar {...baseProps} posts={[]} viewMode="month" />);
    expect(screen.getByText('Nothing queued for this day.')).toBeDefined();
  });
});

it.each([
  ['day', new Date(2026, 5, 14), new Date(2026, 5, 16)],
  ['week', new Date(2026, 5, 8), new Date(2026, 5, 22)],
  ['month', new Date(2026, 4, 15), new Date(2026, 6, 15)],
] as const)('moves by a %s without mutating the selection', (viewMode, previous, next) => {
  const onDateChange = vi.fn();
  render(<PostCalendar {...baseProps} viewMode={viewMode} onDateChange={onDateChange} />);
  fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
  expect(onDateChange).toHaveBeenLastCalledWith(previous);
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(onDateChange).toHaveBeenLastCalledWith(next);
  expect(baseProps.selectedDate).toEqual(new Date(2026, 5, 15));
});

it('sorts the day by publish time and shows the network link while keeping deletion optional', () => {
  const published: SocialPost = {
    ...scheduled,
    id: 'live',
    body: 'Early post',
    platform: null,
    status: 'published',
    scheduledAt: undefined,
    publishedAt: new Date(2026, 5, 15, 7),
    externalLink: 'https://example.test/post',
    media: [{ id: 'a', type: 'image', filename: 'a.png', url: '/a.png', size: 24 }],
  };
  const remove = vi.fn();
  const props = { ...baseProps, profiles: [], posts: [scheduled, published], onPostDelete: remove };
  render(<PostCalendar {...props} viewMode="day" />);
  const rows = screen.getAllByText(/Early post|Scheduled post/);
  expect(rows.map((row) => row.textContent)).toEqual([published.body, scheduled.body]);
  expect(screen.getByText('Channel')).toBeTruthy();
  fireEvent.click(rows[0]);
  expect(screen.getByRole('link', { name: 'Open post' }).getAttribute('href')).toBe(
    published.externalLink,
  );
  expect(screen.getByRole('dialog').querySelector('img')?.getAttribute('src')).toBe('/a.png');
  fireEvent.click(screen.getByText('Delete in Buffer'));
  fireEvent.click(screen.getByText('Keep it'));
  expect(remove).not.toHaveBeenCalled();
  expect(screen.getByText('Post in Buffer')).toBeTruthy();
});
