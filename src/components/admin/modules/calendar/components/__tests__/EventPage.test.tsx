/**
 * EventPage — render and submit tests
 * ==================================
 *
 * Locks the page titles, the submit button, and the payload the form hands
 * to `onSubmit`: date + start time + duration must turn into ISO `start_at` /
 * `end_at`, and a selected client must land in both `client_id` and the
 * `attendees` map (the backend derives the `client` relation from it).
 *
 * useClients (React Query) and useSearchInputAutofillGuard are mocked so the
 * component renders without a QueryClientProvider.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { asksBeforeClosing, renderInRouter, screen, fireEvent } from '@/test/utils';

const clients = [
  {
    id: 'client-1',
    full_name: 'Shawn Francisco',
    preferred_name: 'Shawn',
    email: 'shawn@example.com',
    phone: null,
    date_of_birth: null,
    created_by: 'system',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  },
];

let loadedClients: typeof clients | undefined = clients;
vi.mock('@/hooks/useClients', () => ({
  useClients: () => ({ data: loadedClients, isLoading: false, isError: !loadedClients }),
}));

vi.mock('@/shared/forms/useSearchInputAutofillGuard', () => ({
  useSearchInputAutofillGuard: () => ({
    id: 'search',
    name: 'search',
    type: 'text',
    readOnly: false,
    autoComplete: 'off',
  }),
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { EventPage } from '../EventPage';
import type { CalendarEvent } from '../../types';

const noop = vi.fn();
const noopSubmit = vi.fn();

const existingEvent = {
  id: 'ev-1',
  user_id: 'u-1',
  title: 'My Meeting',
  description: 'Bring the statements',
  event_type: 'review',
  start_at: new Date(2026, 8, 7, 9, 20).toISOString(),
  end_at: new Date(2026, 8, 7, 10, 30).toISOString(),
  location_type: 'virtual',
  location: null,
  video_link: 'https://meet.example.com/abc',
  status: 'scheduled',
  client_id: 'client-1',
  attendees: { 'client-1': { name: 'Shawn Francisco', email: 'shawn@example.com' } },
  created_by: 'u-1',
  created_at: '2026-01-01T09:00:00.000Z',
  updated_at: '2026-01-01T09:00:00.000Z',
  recurrence_rule: JSON.stringify({ frequency: 'weekly', interval: 2, endDate: '2026-12-01' }),
} as unknown as CalendarEvent;

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollIntoView = vi.fn();
  loadedClients = clients;
});

describe('EventPage', () => {
  it('shows a new event as a page with "New event"', () => {
    renderInRouter(<EventPage initialMode="edit" onClose={noop} onSubmit={noopSubmit} />);

    expect(screen.getByRole('heading', { level: 1, name: 'New event' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Back to calendar' })).toBeTruthy();
  });

  it('opens an existing event in view, then Edit shows the form', () => {
    renderInRouter(
      <EventPage onClose={noop} onSubmit={noopSubmit} event={existingEvent} onDelete={noop} />,
    );

    expect(screen.getByRole('heading', { level: 1, name: 'My Meeting' })).toBeTruthy();
    expect(screen.queryByLabelText('Event title')).toBeNull();
    expect(screen.getByText('Bring the statements')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect((screen.getByLabelText('Event title') as HTMLInputElement).value).toBe('My Meeting');
    expect(screen.getByText('Edit event')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Event title')).toBeNull();
  });

  it('stays in view without edit rights', () => {
    renderInRouter(
      <EventPage onClose={noop} onSubmit={noopSubmit} event={existingEvent} canEdit={false} />,
    );
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('shows "Edit event" when opened straight into the form', () => {
    renderInRouter(
      <EventPage initialMode="edit" onClose={noop} onSubmit={noopSubmit} event={existingEvent} />,
    );

    expect(screen.getByText('Edit event')).toBeTruthy();
  });

  it('shows a Create Event submit button when open with no event', () => {
    renderInRouter(<EventPage initialMode="edit" onClose={noop} onSubmit={noopSubmit} />);

    expect(screen.getByRole('button', { name: /create event/i })).toBeTruthy();
  });

  it('offers date, start time and duration instead of raw datetime inputs', () => {
    renderInRouter(<EventPage initialMode="edit" onClose={noop} onSubmit={noopSubmit} />);

    // With the date that is chosen: "Date" alone would hide it from a screen reader.
    expect(screen.getByRole('button', { name: /^Date: \w{3}, \d+ \w{3} \d{4}$/ })).toBeTruthy();
    // Written as the page writes when the event ends.
    expect(screen.getByRole('combobox', { name: 'Start time' }).textContent).toMatch(/^\d\d:\d\d$/);
    expect(screen.getByRole('combobox', { name: 'Duration' })).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'Event type' })).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'Location type' })).toBeTruthy();
  });

  it('refuses to submit without a title', () => {
    const onSubmit = vi.fn();
    renderInRouter(<EventPage initialMode="edit" onClose={noop} onSubmit={onSubmit} />);

    fireEvent.submit(screen.getByRole('button', { name: /create event/i }).closest('form')!);

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText('Give the event a title')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Fix 1 field to create the event');
  });

  it('submits start and end computed from date, time and duration', () => {
    const onSubmit = vi.fn();
    renderInRouter(<EventPage initialMode="edit" onClose={noop} onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText('Event title'), { target: { value: 'Planning' } });
    fireEvent.click(screen.getByRole('radio', { name: /phone/i }));
    fireEvent.submit(screen.getByRole('button', { name: /create event/i }).closest('form')!);

    expect(onSubmit).toHaveBeenCalledTimes(1);
    const payload = onSubmit.mock.calls[0][0];
    expect(payload.title).toBe('Planning');
    expect(payload.event_type).toBe('meeting');
    expect(payload.location_type).toBe('phone');
    expect(payload.location).toBeNull();
    expect(payload.video_link).toBeNull();
    expect(payload.client_id).toBeNull();
    expect(payload.attendees).toEqual({});
    expect(payload.recurrence_rule).toBeNull();

    const start = new Date(payload.start_at);
    const end = new Date(payload.end_at);
    expect(start.getMinutes() % 15).toBe(0);
    expect(end.getTime() - start.getTime()).toBe(60 * 60 * 1000);
  });

  it('loads an existing event, keeps its odd start time and duration, and maps virtual to video', () => {
    const onSubmit = vi.fn();
    renderInRouter(
      <EventPage
        initialMode="edit"
        onClose={noop}
        onSubmit={onSubmit}
        event={existingEvent}
        onDelete={noop}
      />,
    );

    expect((screen.getByLabelText('Event title') as HTMLInputElement).value).toBe('My Meeting');
    expect(screen.getByRole('radio', { name: /video call/i }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect((screen.getByLabelText('Meeting link') as HTMLInputElement).value).toBe(
      'https://meet.example.com/abc',
    );
    expect(screen.getByText('Shawn Francisco')).toBeTruthy();
    expect((screen.getByLabelText('Repeat interval') as HTMLInputElement).value).toBe('2');
    expect((screen.getByLabelText('Repeat until') as HTMLInputElement).value).toBe('2026-12-01');
    expect(screen.getByRole('button', { name: 'More event actions' })).toBeTruthy();

    fireEvent.submit(screen.getByRole('button', { name: /save changes/i }).closest('form')!);

    const payload = onSubmit.mock.calls[0][0];
    expect(payload.location_type).toBe('video');
    expect(payload.video_link).toBe('https://meet.example.com/abc');
    expect(payload.client_id).toBe('client-1');
    expect(payload.attendees).toEqual({
      'client-1': { name: 'Shawn Francisco', email: 'shawn@example.com', type: 'client' },
    });
    expect(payload.description).toBe('Bring the statements');
    expect(JSON.parse(payload.recurrence_rule)).toEqual({
      frequency: 'weekly',
      interval: 2,
      endDate: '2026-12-01',
    });
    const start = new Date(payload.start_at);
    const end = new Date(payload.end_at);
    expect(start.getHours()).toBe(9);
    expect(start.getMinutes()).toBe(20);
    expect((end.getTime() - start.getTime()) / 60000).toBe(70);
  });

  it('keeps the clients already on an event that the client list does not have', () => {
    const both = {
      'client-0': { name: 'Thandi Example', email: 'thandi@example.com', type: 'client' },
      'client-1': { name: 'Shawn Francisco', email: 'shawn@example.com', type: 'client' },
    };
    const onSubmit = vi.fn();
    loadedClients = undefined; // the list failed; a closed account is missing the same way
    renderInRouter(
      <EventPage
        initialMode="edit"
        onClose={noop}
        onSubmit={onSubmit}
        event={{ ...existingEvent, attendees: both } as unknown as CalendarEvent}
      />,
    );
    fireEvent.change(screen.getByLabelText('Event title'), { target: { value: 'New title' } });
    fireEvent.submit(screen.getByRole('button', { name: /save changes/i }).closest('form')!);

    expect(onSubmit.mock.calls[0][0]).toMatchObject({ title: 'New title', client_id: 'client-1' });
    expect(onSubmit.mock.calls[0][0].attendees).toEqual(both);
    expect(screen.getByRole('button', { name: 'Remove Thandi Example' })).toBeTruthy();
  });

  it('adds the client that was pointed at, also when two share a name', async () => {
    const namesake = { ...clients[0], id: 'client-2', email: 'other@example.com' };
    loadedClients = [clients[0], namesake];
    renderInRouter(<EventPage initialMode="edit" onClose={noop} onSubmit={noopSubmit} />);
    fireEvent.click(screen.getByRole('combobox', { name: /client/i }));
    const options = await screen.findAllByRole('option');
    expect(options).toHaveLength(2);
    fireEvent.pointerMove(options[1]);
    expect(options.map((option) => option.getAttribute('aria-selected'))).toEqual([
      'false',
      'true',
    ]);
  });

  it('removes a client from the chips', () => {
    const onSubmit = vi.fn();
    renderInRouter(
      <EventPage initialMode="edit" onClose={noop} onSubmit={onSubmit} event={existingEvent} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Remove Shawn Francisco' }));
    fireEvent.submit(screen.getByRole('button', { name: /save changes/i }).closest('form')!);

    const payload = onSubmit.mock.calls[0][0];
    expect(payload.client_id).toBeNull();
    expect(payload.attendees).toEqual({});
  });

  it('rejects a meeting link that is not an http(s) URL', () => {
    const onSubmit = vi.fn();
    renderInRouter(<EventPage initialMode="edit" onClose={noop} onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText('Event title'), { target: { value: 'Call' } });
    fireEvent.click(screen.getByRole('radio', { name: /video call/i }));
    fireEvent.change(screen.getByLabelText('Meeting link'), {
      target: { value: 'meet.example.com/abc' },
    });
    fireEvent.submit(screen.getByRole('button', { name: /create event/i }).closest('form')!);

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText('The meeting link must start with http:// or https://')).toBeTruthy();
  });

  it('shows a clash hint for an overlapping event but still allows saving', () => {
    const onSubmit = vi.fn();
    const overlapping = {
      ...existingEvent,
      id: 'ev-2',
      title: 'Portfolio catch-up',
      start_at: new Date(2026, 8, 7, 9, 0).toISOString(),
      end_at: new Date(2026, 8, 7, 12, 0).toISOString(),
    } as CalendarEvent;
    renderInRouter(
      <EventPage
        initialMode="edit"
        onClose={noop}
        onSubmit={onSubmit}
        event={existingEvent}
        events={[existingEvent, overlapping]}
      />,
    );

    expect(screen.getByText(/Clashes with “Portfolio catch-up”/)).toBeTruthy();
    fireEvent.submit(screen.getByRole('button', { name: /save changes/i }).closest('form')!);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('renders system events read-only', () => {
    const birthday = {
      ...existingEvent,
      id: 'birthday-client-1',
      event_type: 'birthday',
      title: 'Shawn Francisco turns 40',
      recurrence_rule: null,
    } as CalendarEvent;
    renderInRouter(<EventPage onClose={noop} onSubmit={noopSubmit} event={birthday} />);

    expect(screen.getByText('Shawn Francisco turns 40')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /save changes/i })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.getByText(/come from the client date of birth/)).toBeTruthy();
  });
});

describe('leaving the form', () => {
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const title = () => screen.getByLabelText('Event title') as HTMLInputElement;
  const question = () => screen.queryByRole('alertdialog');

  it('asks before a change is lost, and lets an unchanged event go', () => {
    const onClose = vi.fn();
    renderInRouter(<EventPage onClose={onClose} onSubmit={noopSubmit} event={existingEvent} />);
    press('Edit');
    press('Cancel');
    press('Edit');
    expect(asksBeforeClosing()).toBe(false);

    fireEvent.change(title(), { target: { value: 'My longer meeting' } });
    expect(asksBeforeClosing()).toBe(true);
    press('Back to calendar');
    expect(question()?.textContent).toContain('What you filled in is not saved');
    press('Stay on Page');
    expect(title().value).toBe('My longer meeting');
    expect(onClose).not.toHaveBeenCalled();

    // Cancel shows the event again, as it is stored.
    press('Cancel');
    press('Discard Changes');
    expect(question()).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'My Meeting' })).toBeTruthy();
    press('Back to calendar');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('asks about a new event once something is filled in, and not while it is being stored', () => {
    const onClose = vi.fn();
    const props = { initialMode: 'edit' as const, onClose, onSubmit: noopSubmit };
    const page = renderInRouter(<EventPage {...props} />);
    expect(asksBeforeClosing()).toBe(false);
    fireEvent.change(title(), { target: { value: 'Yearly review' } });
    press('Cancel');
    expect(question()).toBeTruthy();
    press('Stay on Page');
    page.rerender(<EventPage {...props} isSubmitting />);
    expect(asksBeforeClosing()).toBe(false);
  });
});

describe('what else can be done with an event', () => {
  const menu = async () => {
    fireEvent.keyDown(screen.getByRole('button', { name: 'More event actions' }), { key: 'Enter' });
    return (await screen.findAllByRole('menuitem')).map((item) => item.textContent);
  };
  const page = (event: CalendarEvent, props = {}) =>
    renderInRouter(<EventPage onClose={noop} onSubmit={noopSubmit} event={event} {...props} />);

  it('marks it, and takes a mark back that was made by mistake', async () => {
    const onMark = vi.fn();
    const first = page(existingEvent, { onMark, onDelete: noop });
    expect(await menu()).toEqual(['Mark as completed', 'Mark as cancelled', 'Delete']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Mark as cancelled' }));
    expect(onMark).toHaveBeenCalledWith('cancelled');
    first.unmount();

    page({ ...existingEvent, status: 'cancelled' }, { onMark });
    expect(await menu()).toEqual(['Mark as scheduled']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Mark as scheduled' }));
    expect(onMark).toHaveBeenLastCalledWith('scheduled');
  });

  it('offers nothing to someone who may not change it', () => {
    page(existingEvent, { onMark: noop, canEdit: false });
    expect(screen.queryByRole('button', { name: 'More event actions' })).toBeNull();
  });

  it('says how an event repeats, and that its date is the first meeting', () => {
    const rule = '{"frequency":"weekly","interval":2,"endDate":"2026-12-01"}';
    page({ ...existingEvent, recurrence_rule: rule });
    expect(screen.getByText('Every 2 weeks until 01 Dec 2026')).toBeTruthy();
    expect(screen.getByText('First meeting')).toBeTruthy();
  });
});
