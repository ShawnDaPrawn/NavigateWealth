import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { REPORT_SOURCES } from '../../../../components/admin/modules/reporting/reportSources.ts';
import { get, read } from './helpers/reporting-contract.ts';
import { exportSizes, fixtureId, serveExport } from './helpers/reporting-export-fixture.ts';

const path = '/clients/applications-pipeline';
const key = (i: number) => 'application:' + fixtureId(i);
const applications = (size: number) =>
  Array.from({ length: size }, (_, i) => ({
    key: key(i),
    value: { firstName: 'Applicant ' + i, attachment: 'internal only' },
  })).reverse();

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
    expect(calls[0].projection).not.toContain('attachment');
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
      ...applications(1000).map(({ key }) => ({
        key,
        value: { created_at: before, createdAt: start },
      })),
      { key: key(1000), value: { created_at: start } },
      { key: key(1001), value: { created_at: '', createdAt: end.toISOString() } },
      { key: key(1002), value: { submittedAt: new Date(end.getTime() + 1).toISOString() } },
      { key: key(1003) + ':step:2', value: { submittedAt: '2026-03-03T02:00:00+02:00' } },
      { key: key(1004), value: null },
    ]);
    const res = await get(path + '?startDate=2026-03-03&endDate=2026-03-04');
    expect(res.status).toBe(200);
    const { rows, count } = await res.json();
    expect(count).toBe(4);
    expect(calls.map((p) => p.keys.length)).toEqual([1000, 5]);
    expect(rows.map((row: Record<string, unknown>) => row['Application ID'])).toEqual([
      fixtureId(1000),
      fixtureId(1001),
      fixtureId(1003) + ':step:2',
      fixtureId(1004),
    ]);
    expect(rows[0]['Days Since Submission']).toBe(9);
    expect(rows[0]['Submitted Date']).toBe('2026/03/03');
    expect(rows[1]['Submitted Date']).toBe('2026/03/04');
    expect(rows[2]['Days Since Submission']).toBe(9);
    expect(rows[3]).toMatchObject({
      'Applicant Name': 'Unknown',
      Status: 'Unknown',
      'Submitted Date': '',
      'Days Since Submission': 0,
    });
  });

  it('keeps the legacy name, contact, status and metadata precedence on short pages', async () => {
    const updated = '2026-03-10T12:00:00Z';
    serveExport(
      [
        {
          key: key(1),
          value: {
            firstName: 'Top',
            lastName: 'Level',
            personalInformation: { firstName: 'Primary', phoneNumber: '01' },
            personal: { lastName: 'Ignored' },
            email: 'fixture@example.invalid',
            status: 'pending',
            updatedAt: updated,
            _applicationMeta: { servicesRequested: ['A', 'B'], urgency: 'later' },
            urgency: 'now',
          },
        },
        {
          key: key(2),
          value: {
            personal: { email: 'alt@example.invalid', lastName: 'Other', phone: '02' },
            meta: { servicesRequested: 'C' },
            urgency: 'now',
          },
        },
        {
          key: key(3),
          value: {
            personalInformation: {},
            personal: { firstName: 'Ignored' },
            _applicationMeta: {},
            meta: { servicesRequested: 'Ignored' },
          },
        },
      ],
      { cap: 1 },
    );
    const res = await get(path);
    const { rows } = await res.json();
    expect(rows[0]).toMatchObject({
      'Applicant Name': 'Primary Level',
      Phone: '01',
      Email: 'fixture@example.invalid',
      Status: 'Pending',
      Urgency: 'later',
      'Services Requested': 'A; B',
      'Last Updated': new Date(updated).toLocaleDateString('en-ZA'),
    });
    expect(rows[1]).toMatchObject({
      'Applicant Name': 'Other',
      Email: 'alt@example.invalid',
      Phone: '02',
      'Services Requested': 'C',
      Urgency: 'now',
    });
    expect(rows[2]).toMatchObject({ 'Applicant Name': 'Unknown', 'Services Requested': '' });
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
