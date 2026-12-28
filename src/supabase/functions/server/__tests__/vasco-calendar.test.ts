/** What Vasco tells staff about their calendar. The rest of its tools are in vasco-tools.test.ts. */
import { expect, it, vi } from 'vitest';
import { calendarTool, type CalendarReader } from '../vasco-tools.ts';

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../vasco-rag-service.ts', () => ({ retrieveContext: vi.fn() }));

const staff = { id: 'staff-1', name: 'Adviser', role: 'admin' };
const now = () => new Date('2026-12-05T10:00:00Z');
const ask = (reader: Partial<CalendarReader>, days = 14) =>
  calendarTool(
    staff,
    async () => ({ getEvents: async () => [], getReminders: async () => [], ...reader }),
    now,
  ).run({ days });

it("lists each coming meeting of a series, with the client's name", async () => {
  const series = {
    title: 'Weekly review',
    start_at: '2026-11-04T08:00:00Z',
    end_at: '2026-11-04T08:30:00Z',
    recurrence_rule: '{"frequency":"weekly","interval":1,"endDate":null}',
    client: { id: 'c1', full_name: 'Thandi Example' },
  };
  expect(await ask({ getEvents: async () => [series] })).toMatchObject({
    events: [
      {
        starts: '2026-12-09T08:00:00.000Z',
        ends: '2026-12-09T08:30:00.000Z',
        client: 'Thandi Example',
      },
      { starts: '2026-12-16T08:00:00.000Z' },
    ],
  });
});
