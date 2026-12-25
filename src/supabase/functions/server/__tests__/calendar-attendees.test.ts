import { afterEach, expect, it, vi } from 'vitest';
import { CalendarService } from '../calendar-service.ts';

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

afterEach(() => vi.unstubAllGlobals());

it('filters a joint review by any attendee across pages, retaining owner and date filters', async () => {
  const rows = [
    {
      id: 'one',
      client_id: 'primary',
      attendees: { primary: { name: 'Sam' }, second: { name: 'Kay' } },
    },
    { id: 'two', client_id: null, attendees: [{ id: 'second' }, 'third'] },
    { id: 'three', client_id: 'other' },
  ];
  vi.stubGlobal('Deno', {
    env: { get: (key: string) => (key === 'SUPABASE_URL' ? 'https://example.test' : 'test') },
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const q = new URL(url).searchParams;
      expect(q.get('created_by')).toBe('eq.adviser');
      expect(q.get('start_at')).toBe('gte.2027-01-01T00:00:00.000Z');
      expect(q.has('client_id')).toBe(false);
      const offset = Number(q.get('offset') || 0);
      return new Response(JSON.stringify(rows.slice(offset, offset + 1)), {
        headers: { 'Content-Range': offset + '-' + offset + '/' + rows.length },
      });
    }),
  );
  const service = new CalendarService();
  const list = async (clientId: string) =>
    (await service.getEvents('adviser', { start: new Date('2027-01-01'), clientId })).map(
      (e) => e.id,
    );
  expect(await list('primary')).toEqual(['one']);
  expect(await list('second')).toEqual(['one', 'two']);
  expect(await list('third')).toEqual(['two']);
  expect(await list('missing')).toEqual([]);
});
