import { renderWithQueryClient, screen } from '@/test/utils';
import { expect, it, vi } from 'vitest';

import { useEvents, eventKeys } from '..';

const { fetchEvents } = vi.hoisted(() => ({ fetchEvents: vi.fn() }));
vi.mock('../api', () => ({ calendarApi: { fetchEvents } }));

function Appointments({ clientId }: { clientId: string }) {
  const { data } = useEvents({ clientId });
  return (
    <ul>
      {data?.map((event) => (
        <li key={event.id}>{event.title}</li>
      ))}
    </ul>
  );
}

it('keeps one client’s event list out of another client’s results and caches both', async () => {
  const first = [{ id: 'one', title: 'Portfolio review' }];
  const second = [{ id: 'two', title: 'Tax consultation' }];
  fetchEvents.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
  const { rerender, queryClient } = renderWithQueryClient(<Appointments clientId="a" />);
  expect(await screen.findByText('Portfolio review')).toBeTruthy();
  rerender(<Appointments clientId="b" />);
  expect(await screen.findByText('Tax consultation')).toBeTruthy();
  expect(screen.queryByText('Portfolio review')).toBeNull();
  expect(fetchEvents).toHaveBeenLastCalledWith({ clientId: 'b' });
  expect(queryClient.getQueryData(eventKeys.list({ clientId: 'a' }))).toEqual(first);
  expect(queryClient.getQueryData(eventKeys.list({ clientId: 'b' }))).toEqual(second);
});
