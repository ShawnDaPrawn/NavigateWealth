/**
 * Calendar: "Calendar" header, Month · Week · Day · Agenda in the address,
 * filter chips beside search, and an event as a page (?event=<id>, ?event=new).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router';
import { DataRouter } from '@/test/DataRouter';
import type { CalendarEvent } from '../types';

// The Day view shows today's events, so the clock is pinned. A "today" taken
// when this file loaded put the review on yesterday in a run that crossed
// midnight.
const NOW = new Date(2026, 11, 16, 9, 0);
const at = (h: number) => new Date(2026, 11, 16, h, 0).toISOString();
const review = {
  id: 'ev-1',
  title: 'Annual review',
  event_type: 'review',
  start_at: at(10),
  end_at: at(11),
  location_type: 'video',
  status: 'scheduled',
  description: 'Bring the statements',
  video_link: 'https://example.test/review',
  location: 'Cape Town',
  recurrence_rule: null as string | null,
} as unknown as CalendarEvent;

const client = { id: 'c1', full_name: 'Lindiwe Dube', email: 'l@x.co' };
const linked = { ...review, client, client_id: client.id, video_link: null, description: null };
const cancelled = { ...review, id: 'ev-2', title: 'Called off', status: 'cancelled' };
const birthday = { ...linked, id: 'birthday-c1', event_type: 'birthday', title: 'Birthday today' };
const renewal = { ...linked, id: 'renewal-p2', event_type: 'renewal', title: 'Policy due' };
const tasks = [
  {
    id: 't1',
    title: 'Send quote',
    description: 'Check premium',
    due_date: at(8),
    status: 'completed',
  },
  { id: 't2', title: 'Hidden', due_date: at(8), status: 'archived' },
  { id: 't3', title: 'Undated' },
];

const toastError = vi.hoisted(() => vi.fn());
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: (m: string) => toastError(m), info: vi.fn() },
}));
const ev = vi.hoisted(() => ({
  loading: false,
  error: null as Error | null,
  linked: false,
  withoutToDo: false,
  accessUnknown: false,
  rule: null as string | null,
  /** The whole list is not there; only a filtered one is. */
  unfilteredMissing: false,
  more: [] as unknown[],
  taskClient: 'c1',
  update: vi.fn(async (_: unknown) => ({})),
  remove: vi.fn(async (_: string) => undefined),
}));
vi.mock('../hooks', () => {
  const mutation = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false });
  return {
    useEvents: (filters: { search?: string; eventStatuses?: string[] }) => ({
      data:
        ev.loading || ev.error || (ev.unfilteredMissing && !filters?.search)
          ? []
          : [{ ...review, recurrence_rule: ev.rule }, ...(ev.more as CalendarEvent[])].filter(
              (e) =>
                (!filters?.search ||
                  e.title.toLowerCase().includes(filters.search.toLowerCase())) &&
                (!filters?.eventStatuses?.length || filters.eventStatuses.includes(e.status)),
            ),
      isLoading: ev.loading,
      error: ev.error,
      refetch: vi.fn(),
    }),
    useCreateEvent: mutation,
    useUpdateEvent: () => ({ ...mutation(), mutateAsync: ev.update }),
    useDeleteEvent: () => ({ ...mutation(), mutateAsync: ev.remove }),
    useClientBirthdays: () => ({ data: ev.linked ? [birthday] : [] }),
  };
});
vi.mock('../hooks/usePolicyRenewals', () => ({
  usePolicyRenewals: () => ({ data: ev.linked ? [renewal] : [] }),
}));
vi.mock('../../tasks', () => ({
  useTasks: (enabled: boolean) => ({ data: ev.linked && enabled ? tasks : [] }),
  useBoardClients: (_: unknown, wanted: boolean) =>
    wanted ? new Map([['t1', { id: ev.taskClient }]]) : undefined,
}));
vi.mock('../../personnel', () => ({
  useCurrentUserPermissions: () => ({
    can: (module: string) => module !== 'tasks' || !ev.withoutToDo,
    canDo: () => true,
    isLoading: ev.accessUnknown,
  }),
}));
vi.mock('@/hooks/useClients', () => ({
  useClients: () => ({ data: [client] }),
}));
vi.mock('../components/EventPage', () => ({
  EventPage: (props: {
    event?: CalendarEvent | null;
    events?: CalendarEvent[];
    onClose: () => void;
    onMark?: (mark: 'cancelled') => void;
    onDelete?: () => void;
  }) => (
    <div>
      <h1>{props.event ? props.event.title : 'New event'}</h1>
      <p>Starts {props.event?.start_at}</p>
      <p>Checked for clashes with: {props.events?.map((e) => e.title).join(', ')}</p>
      <button onClick={props.onClose}>Back to calendar</button>
      <button onClick={() => props.onMark?.('cancelled')}>Mark as cancelled</button>
      <button onClick={props.onDelete}>Delete this event</button>
    </div>
  ),
}));

import { CalendarModule } from '../CalendarModule';

function Location() {
  return <output data-testid="search">{useLocation().search}</output>;
}
async function choose(chip: string, option: string | RegExp) {
  fireEvent.pointerDown(screen.getByRole('button', { name: chip }), { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByRole('menuitem', { name: option }));
}
function renderAt(url = '/admin?module=calendar') {
  render(
    <DataRouter initialEntries={[url]}>
      <CalendarModule />
      <Location />
    </DataRouter>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  toastError.mockClear();
  ev.loading = false;
  ev.error = null;
  ev.linked = false;
  ev.withoutToDo = false;
  ev.accessUnknown = false;
  ev.rule = null;
  ev.unfilteredMissing = false;
  ev.more = [];
});

describe('Calendar page', () => {
  it('is called Calendar, with the view switch and filter chips beside search', () => {
    renderAt();
    expect(screen.getByRole('heading', { level: 1, name: 'Calendar' })).toBeDefined();
    for (const v of ['Month', 'Week', 'Day', 'Agenda']) {
      expect(screen.getByRole('tab', { name: v })).toBeDefined();
    }
    expect(screen.getByLabelText('Search events')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Filter by event type' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Filter by status' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Filter by client' })).toBeDefined();
    expect(screen.queryByRole('button', { name: /^Filters/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Previous month' })).toBeDefined();
    expect(screen.getByRole('list', { name: 'Colour key' })).toBeDefined();
  });

  it('keeps the view in the address and lists the day', async () => {
    renderAt();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Day' }), { button: 0 });
    await waitFor(() =>
      expect(screen.getByTestId('search').textContent).toBe('?module=calendar&view=day'),
    );
    expect(screen.getByText('Annual review')).toBeDefined();
    expect(screen.getByText('1 item')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'Annual review' }));
    expect(screen.getByTestId('search').textContent).toBe('?module=calendar&view=day&event=ev-1');
  });

  it('shows an event that repeats on its later days too, and opens it from there', async () => {
    ev.rule = '{"frequency":"weekly","interval":1,"endDate":"2026-12-30"}';
    renderAt('/admin?module=calendar&view=day&date=2026-12-23');
    expect(screen.getByText('Annual review')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'Annual review' }));
    cleanup();
    renderAt('/admin?module=calendar');
    expect(screen.getAllByRole('button', { name: '10:00 Annual review' })).toHaveLength(3);
    cleanup();
    renderAt('/admin?module=calendar&view=day&date=2026-12-24');
    expect(screen.queryByText('Annual review')).toBeNull();
  });

  it('opens the event itself from a later day, so that saving it does not move its first day', async () => {
    ev.rule = '{"frequency":"weekly","interval":1,"endDate":"2026-12-30"}';
    renderAt('/admin?module=calendar&view=day&date=2026-12-23');
    fireEvent.change(screen.getByLabelText('Search events'), { target: { value: 'annual' } });
    await waitFor(() => screen.getByRole('button', { name: 'Clear filters' }));
    // The page asks for the list without the filters, which may be a while.
    ev.unfilteredMissing = true;
    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'Annual review' }));
    expect(screen.getByText(`Starts ${at(10)}`)).toBeDefined();
  });

  it('cancels every meeting of a series only after a question, and closes a deleted event', async () => {
    ev.rule = '{"frequency":"weekly","interval":1,"endDate":null}';
    renderAt('/admin?module=calendar&event=ev-1');
    const press = async (name: string) =>
      fireEvent.click(await screen.findByRole('button', { name }));
    await press('Mark as cancelled');
    expect((await screen.findByRole('alertdialog')).textContent).toContain('repeats every week');
    expect(ev.update).not.toHaveBeenCalled();
    await press('Cancel all meetings');
    await waitFor(() =>
      expect(ev.update).toHaveBeenCalledWith({ id: 'ev-1', status: 'cancelled' }),
    );
    expect(screen.getByTestId('search').textContent).toContain('event=ev-1');

    // An event the server kept stays open.
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    ev.remove.mockRejectedValueOnce(new Error('offline'));
    await press('Delete this event');
    await press('Delete all meetings');
    await waitFor(() => expect(quiet).toHaveBeenCalled());
    quiet.mockRestore();
    expect(screen.getByTestId('search').textContent).toContain('event=ev-1');
    await press('Delete this event');
    await press('Delete all meetings');
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'Calendar' }));
    expect(ev.remove).toHaveBeenLastCalledWith('ev-1');
  });

  it('opens Add event as a page at ?event=new and goes back', async () => {
    renderAt();
    fireEvent.click(screen.getByRole('button', { name: 'Add event' }));
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'New event' }));
    expect(screen.getByTestId('search').textContent).toBe('?module=calendar&event=new');
    fireEvent.click(screen.getByRole('button', { name: 'Back to calendar' }));
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'Calendar' }));
  });

  it('checks a new event for clashes with the events the filters hide', async () => {
    renderAt('/admin?module=calendar&view=day');
    fireEvent.change(screen.getByLabelText('Search events'), { target: { value: 'zzz' } });
    await waitFor(() => expect(screen.queryByText('Annual review')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Add event' }));
    expect(await screen.findByText('Checked for clashes with: Annual review')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Back to calendar' }));
    expect(await screen.findByText('No events match your filters')).toBeDefined();
  });

  it('opens the event named in the address and drops an unknown one', async () => {
    renderAt('/admin?module=calendar&event=ev-1');
    await waitFor(() => screen.getByRole('heading', { level: 1, name: 'Annual review' }));
    cleanup();
    renderAt('/admin?module=calendar&event=nope');
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Event not found'));
    expect(screen.getByTestId('search').textContent).toBe('?module=calendar');
  });

  it('keeps the shown date in the address and opens on it after a reload', async () => {
    renderAt();
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
    await waitFor(() =>
      expect(screen.getByTestId('search').textContent).toMatch(
        /^\?module=calendar&date=\d{4}-\d{2}-\d{2}$/,
      ),
    );
    cleanup();
    renderAt('/admin?module=calendar&view=day&date=2026-11-12');
    expect(screen.getByRole('heading', { name: 'Thursday, 12 November 2026' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    await waitFor(() =>
      expect(screen.getByTestId('search').textContent).toBe('?module=calendar&view=day'),
    );
  });

  it('shows a grid-shaped skeleton while events load', () => {
    ev.loading = true;
    renderAt();
    expect(screen.getByRole('status', { name: 'Loading events' })).toBeDefined();
  });

  it('keeps a linked event in the address while events fail to load', () => {
    ev.error = new Error('boom');
    renderAt('/admin?module=calendar&event=ev-1');
    expect(screen.getByRole('heading', { name: 'Unable to load your calendar' })).toBeDefined();
    expect(toastError).not.toHaveBeenCalledWith('Event not found');
    expect(screen.getByTestId('search').textContent).toBe('?module=calendar&event=ev-1');
  });

  it('says when no event matches the filters, with Clear filters', async () => {
    renderAt('/admin?module=calendar&view=day');
    fireEvent.change(screen.getByLabelText('Search events'), { target: { value: 'zzz' } });
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'No events match your filters' })).toBeDefined(),
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' }).at(-1)!);
    await waitFor(() => expect(screen.getByText('Annual review')).toBeDefined());
  });
});

describe('Linked calendar entries', () => {
  beforeEach(() => {
    ev.linked = true;
  });
  const item = (title: string) => within(screen.getByText(title).closest('li')!);
  const click = (title: string, name: string) =>
    fireEvent.click(item(title).getByRole('button', { name }));

  it('distinguishes scheduled meetings from all-day reminders and opens the linked client', () => {
    renderAt('/admin?module=calendar&view=agenda');
    expect(screen.getAllByText('All day')).toHaveLength(3);
    expect(screen.queryByText(/Hidden|Undated/)).toBeNull();
    click('Annual review', 'Show details');
    const reviewItem = item('Annual review');
    expect(reviewItem.getByText('10:00–11:00')).toBeTruthy();
    expect(reviewItem.getByText('Cape Town')).toBeTruthy();
    expect(reviewItem.getByRole('link').getAttribute('href')).toBe(review.video_link);
    click('Annual review', 'Hide details');
    expect(reviewItem.queryByRole('link')).toBeNull();
    click('Birthday today', 'Show details');
    click('Policy due', 'Show details');
    expect(item('Birthday today').getByText(/client date of birth/)).toBeTruthy();
    expect(item('Policy due').getByText(/policy inception dates/)).toBeTruthy();
    expect(item('Policy due').getByText('Policy renewal · Lindiwe Dube')).toBeTruthy();
    expect(item('Policy due').queryByText('Cape Town')).toBeNull();
    click('Policy due', 'Open client');
    expect(screen.getByTestId('search').textContent).toContain('clientId=c1');
  });

  it('asks for no tasks, and does not explain their colour, without To-Do', () => {
    renderAt('/admin?module=calendar&view=agenda');
    expect(screen.getAllByText('Send quote').length).toBeGreaterThan(0);
    expect(within(screen.getByLabelText('Colour key')).getByText('Task due')).toBeDefined();
    cleanup();
    ev.withoutToDo = true;
    renderAt('/admin?module=calendar&view=agenda');
    expect(screen.queryByText('Send quote')).toBeNull();
    expect(within(screen.getByLabelText('Colour key')).queryByText('Task due')).toBeNull();
    expect(screen.getByText('Birthday today')).toBeDefined();
  });

  it.each(['month', 'agenda'])(
    'shows cancelled events in the %s view when the status asks for them, and only those',
    async (view) => {
      ev.more = [cancelled];
      renderAt('/admin?module=calendar&view=' + view);
      expect(screen.queryByText(/Called off/)).toBeNull();
      await choose('Filter by status', 'Cancelled');
      expect(await screen.findByText(/Called off/)).toBeDefined();
      expect(screen.queryByText(/Annual review|Birthday today|Policy due|Hidden/)).toBeNull();
    },
  );

  it.each([
    ['c1', 1],
    ['c2', 0],
  ])('filters tasks by their client: a task of %s', async (id, shown) => {
    ev.taskClient = id;
    renderAt('/admin?module=calendar&view=agenda');
    await choose('Filter by client', /Lindiwe Dube/);
    expect(await screen.findByRole('button', { name: /^Client: / })).toBeDefined();
    expect(screen.queryAllByText('Send quote')).toHaveLength(shown);
  });

  it('searches task descriptions and opens the original task without its calendar prefix', async () => {
    renderAt('/admin?module=calendar&view=week');
    fireEvent.change(screen.getByLabelText('Search events'), { target: { value: 'PREMIUM' } });
    await waitFor(() => expect(screen.queryByText('Policy due')).toBeNull());
    expect(screen.queryByText('Birthday today')).toBeNull();
    click('Send quote', 'Show details');
    expect(screen.getByText('Linked from To-Do')).toBeTruthy();
    expect(screen.getByText('Check premium')).toBeTruthy();
    click('Send quote', 'Open task');
    expect(screen.getByTestId('search').textContent).toBe('?module=tasks&task=t1');
  });
});
