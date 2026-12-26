/** Calendar page, real event form and query hooks, in-memory appointments. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CalendarPDFExportModal } from '../components/CalendarPDFExportModal';
import { CalendarModule } from '../CalendarModule';
import type { CalendarEvent, CalendarFilters, UpdateEventInput } from '../types';
import { buildRecurrenceRule } from '../recurrence';

const at = (day: number, hour: number) => new Date(2027, 0, day, hour).toISOString();
const review: CalendarEvent = {
  id: 'series-1',
  title: 'Planning review',
  event_type: 'review',
  status: 'scheduled',
  start_at: at(4, 10),
  end_at: at(4, 11),
  location_type: 'in_person',
  client_id: 'a',
  attendees: { a: { name: 'Client A' }, b: { name: 'Client B' } },
  user_id: 'owner',
  description: null,
  location: null,
  video_link: null,
  created_by: 'owner',
  created_at: at(1, 9),
  updated_at: at(1, 9),
  recurrence_rule: buildRecurrenceRule({ frequency: 'weekly', interval: 1, endDate: '2027-01-25' }),
};
let saved: CalendarEvent;
const update = vi.fn(async (id: string, changes: UpdateEventInput) => {
  saved = { ...saved, ...changes, id };
  return saved;
});
vi.mock('../api', () => ({
  calendarApi: {
    fetchEvents: async (filters: Partial<CalendarFilters>) => {
      if (filters.eventTypes?.length && !filters.eventTypes.includes(saved.event_type)) return [];
      if (filters.eventStatuses?.length && !filters.eventStatuses.includes(saved.status)) return [];
      return [saved];
    },
    updateEvent: (id: string, changes: UpdateEventInput) => update(id, changes),
  },
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock('../hooks/useClientBirthdays', () => ({ useClientBirthdays: () => ({ data: [] }) }));
vi.mock('../hooks/usePolicyRenewals', () => ({ usePolicyRenewals: () => ({ data: [] }) }));
vi.mock('../../tasks', () => ({
  useBoardClients: () => undefined,
  useTasks: () => ({ data: [] }),
}));
vi.mock('../../personnel', () => ({ useCurrentUserPermissions: () => ({ canDo: () => true }) }));
vi.mock('@/hooks/useClients', () => ({ useClients: () => ({ isError: true }) }));

async function visit(view = 'day') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/admin?module=calendar&date=2027-01-11&view=' + view]}>
        <CalendarModule />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(screen.queryByLabelText('Loading events')).toBeNull());
}
async function filter(field: string, value: string) {
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Filter by ' + field }), {
    button: 0,
    ctrlKey: false,
  });
  fireEvent.click(await screen.findByRole('menuitem', { name: value }));
  await waitFor(() => expect(screen.queryByLabelText('Loading events')).toBeNull());
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 0, 11, 9, 55));
  update.mockClear();
  saved = { ...review };
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe('Calendar appointments', () => {
  it('prints cancellations only on request and labels them in the schedule', () => {
    const events = [{ ...review, status: 'cancelled' as const, recurrence_rule: null }];
    const props = { open: true, onClose: vi.fn(), events };
    const { rerender } = render(<CalendarPDFExportModal {...props} />);
    expect(screen.queryByText('Planning review')).toBeNull();
    rerender(<CalendarPDFExportModal {...props} showCancelled />);
    expect(screen.getByText('Planning review').closest('tr')?.textContent).toContain('Cancelled');
  });

  it('keeps the print dialog open when the day is cleared and enables printing after replacement', () => {
    render(<CalendarPDFExportModal open onClose={vi.fn()} events={[review]} />);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Day' }), { button: 0, ctrlKey: false });
    const day = screen.getByLabelText('Day');
    const print = screen.getByRole('button', { name: /Print/ }) as HTMLButtonElement;
    fireEvent.change(day, { target: { value: '' } });
    expect(print.disabled).toBe(true);
    expect(screen.queryByText('Planning review')).toBeNull();
    fireEvent.change(day, { target: { value: '2027-01-04' } });
    expect(print.disabled).toBe(false);
    expect(screen.getByText('Planning review')).toBeTruthy();
  });

  it('opens a repeat on its own day, then saves the original series without overwriting attendees during a lookup outage', async () => {
    await visit();
    fireEvent.click(await screen.findByRole('button', { name: 'Details' }));
    expect(await screen.findByText(/Monday, 11 January 2027/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('button', { name: 'Date' }).textContent).toContain('4 Jan 2027');
    expect(screen.getByText('Client A')).toBeTruthy();
    expect(screen.getByText('Client B')).toBeTruthy();
    expect(screen.queryByText(/Clashes with/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Event title'), { target: { value: 'Renamed review' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByText('Renamed review');
    expect(update).toHaveBeenCalledTimes(1);
    const [id, patch] = update.mock.calls[0];
    expect(id).toBe(review.id);
    expect(patch).not.toHaveProperty('attendees');
    expect(patch).not.toHaveProperty('client_id');
    expect(saved).toEqual({ ...review, title: 'Renamed review' });
  });
  it('shows all four Monday occurrences on the month grid', async () => {
    await visit('month');
    expect(screen.getAllByText(/Planning review/)).toHaveLength(4);
  });
  it('uses the same four occurrences for the January print schedule', () => {
    render(<CalendarPDFExportModal open onClose={vi.fn()} events={[review]} />);
    expect(screen.getAllByText('Planning review')).toHaveLength(4);
  });
  it('shows an occurrence in the next week', async () => {
    await visit('week');
    expect(screen.getByText('Planning review')).toBeTruthy();
  });
  it('keeps agenda details independent for two occurrences of a series', async () => {
    await visit('agenda');
    const toggles = screen.getAllByRole('button', { name: 'Show details' });
    // The 14-day agenda starts on 11 January. The third Monday (25th) is outside it.
    expect(toggles).toHaveLength(2);
    fireEvent.click(toggles[0]);
    expect(screen.getAllByText('No description')).toHaveLength(1);
  });
  it('hides cancellations by default and displays them when explicitly requested', async () => {
    saved.status = 'cancelled';
    await visit();
    expect(screen.queryByText('Planning review')).toBeNull();
    await filter('status', 'Cancelled');
    expect(screen.getByText('Planning review')).toBeTruthy();
  });
  it('warns about a hidden review when creating a call, then restores the filtered list', async () => {
    await visit();
    expect(screen.getByText('Planning review')).toBeTruthy();
    await filter('event type', 'Call');
    expect(screen.queryByText('Planning review')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add event' }));
    expect(await screen.findByText(/Clashes with “Planning review”/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back to calendar' }));
    expect(await screen.findByText('No events match your filters')).toBeTruthy();
  });
});
