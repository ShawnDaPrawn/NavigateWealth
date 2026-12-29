import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { REPORT_SOURCES } from '../../../../components/admin/modules/reporting/reportSources.ts';
import { get, read } from './helpers/reporting-contract.ts';
import { exportSizes, fixtureId, serveExport } from './helpers/reporting-export-fixture.ts';

const path = '/clients/applications-pipeline';
const key = (i: number) => 'application:' + fixtureId(i);
const application = (i: number, value: Record<string, unknown>) => ({
  key: key(i),
  value: { user_id: 'client-' + i, ...value },
});
const applications = (size: number) =>
  Array.from({ length: size }, (_, i) =>
    application(i, {
      application_data: { firstName: 'Applicant ' + i, idNumber: 'internal only' },
      attachment: 'internal only',
    }),
  ).reverse();

beforeEach(() => {
  read.mockReset();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-03-12T00:00:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('application pipeline spreadsheet', () => {
  it.each(exportSizes)('returns each of %i applications exactly once', async (size) => {
    const calls = serveExport([
      ...applications(size),
      { key: 'application-summary:other', value: null },
      { key: 'applications:extra', value: null },
    ]);
    const res = await get(path);
    expect(res.status).toBe(200);
    const { count, rows } = await res.json();
    expect(count).toBe(size);
    expect(calls.map((p) => p.cursor)).toEqual([
      undefined,
      ...(size > 1000 ? [key(999)] : []),
      ...(size > 2000 ? [key(1999)] : []),
    ]);
    expect(calls[0].prefix).toBe('application:');
    expect(calls[0].projection).not.toMatch(/attachment|idNumber|application_data(?!->)/);
    expect(rows.map((row: Record<string, unknown>) => row['Application ID'])).toEqual(
      Array.from({ length: size }, (_, i) => fixtureId(i)),
    );
    for (const i of [0, 999, 1000, 1999, 2000, size - 1]) {
      if (i < 0 || i >= size) continue;
      expect(rows[i]['Applicant Name']).toBe('Applicant ' + i);
      expect(Object.keys(rows[i])).toEqual(REPORT_SOURCES['applications-pipeline'].columns);
    }
  });

  it('filters after paging even if every row in the first page is outside the window', async () => {
    // The chosen days are South African days: 22:00 UTC to 22:00 UTC.
    const before = '2026-03-02T21:59:59.999Z',
      start = '2026-03-02T22:00:00Z';
    const end = new Date('2026-03-04T21:59:59.999Z');
    const calls = serveExport([
      // Begun inside the window, but sent in on the evening before it.
      ...Array.from({ length: 1000 }, (_, i) =>
        application(i, { submitted_at: before, created_at: start }),
      ),
      application(1000, { submitted_at: start, created_at: before }),
      application(1001, { submitted_at: end.toISOString() }),
      application(1002, { submitted_at: new Date(end.getTime() + 1).toISOString() }),
      // Not sent in yet: it belongs to the day on which it began.
      application(1003, { submitted_at: null, created_at: '2026-03-03T02:00:00+02:00' }),
      application(1004, {}),
    ]);
    const res = await get(path + '?startDate=2026-03-03&endDate=2026-03-04');
    expect(res.status).toBe(200);
    const { rows, count } = await res.json();
    expect(count).toBe(4);
    expect(calls.map((p) => p.keys.length)).toEqual([1000, 5]);
    expect(rows.map((row: Record<string, unknown>) => row['Application ID'])).toEqual(
      [1000, 1001, 1003, 1004].map(fixtureId),
    );
    expect(rows.map((row: Record<string, unknown>) => row['Submitted Date'])).toEqual([
      '2026/03/03',
      '2026/03/04',
      '',
      '',
    ]);
    expect(rows.map((row: Record<string, unknown>) => row['Days Since Submission'])).toEqual([
      9,
      8,
      '',
      '',
    ]);
    // Nothing is known about the last one but that it exists.
    expect(rows[3]).toMatchObject({ 'Applicant Name': 'Unknown', Email: '', Status: 'Unknown' });
  });

  it('counts the days on the calendar, so what came in on one day is equally old', async () => {
    serveExport(
      ['2026-03-10T00:30:00+02:00', '2026-03-10T23:30:00+02:00', '2026-03-12T01:00:00+02:00'].map(
        (submitted_at, i) => application(i, { submitted_at }),
      ),
    );
    const { rows } = await (await get(path)).json();
    expect(rows.map((row: Record<string, unknown>) => row['Days Since Submission'])).toEqual([
      2, 2, 0,
    ]);
  });

  it('lists what the Applications page lists, also on short pages', async () => {
    const data = { application_data: { firstName: 'Listed' } };
    serveExport(
      [
        application(1, data),
        { key: key(1) + ':step_1', value: { user_id: 'client-1', stepNumber: 1, ...data } },
        application(2, { ...data, deprecated: true }),
        // One without a client, and an entry with nothing in it.
        { key: key(3), value: { status: 'approved' } },
        { key: key(4), value: null },
        application(5, data),
      ],
      { cap: 1 },
    );
    const { rows } = await (await get(path)).json();
    expect(rows.map((row: Record<string, unknown>) => row['Application ID'])).toEqual(
      [1, 5].map(fixtureId),
    );
  });

  it('denies a non-admin without a database request', async () => {
    expect((await get(path, 'client')).status).toBe(403);
    expect(read).not.toHaveBeenCalled();
  });

  it('never returns partial rows or database error details after a late failure', async () => {
    const calls = serveExport(applications(1001), {
      intercept: (_, i) =>
        i === 1 ? Response.json({ message: 'suppressed details' }, { status: 400 }) : undefined,
    });
    const res = await get(path);
    expect(calls).toHaveLength(2);
    expect(res.status).toBe(500);
    expect(await res.text()).not.toMatch(/suppressed details|"rows":|Applicant 0/);
  });
});
