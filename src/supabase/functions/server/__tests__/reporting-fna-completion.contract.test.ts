/**
 * The FNA completion spreadsheet and the counts beside it, over needs analyses
 * stored where the six wizards really store them. All of them used to read
 * `fna:`, which holds nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REPORT_SOURCES } from '../../../../components/admin/modules/reporting/reportSources.ts';
import { get, service } from './helpers/reporting-contract.ts';
import { kvStore } from './helpers/contract-harness.ts';

const ADVISER = '11111111-1111-4111-8111-111111111111';
const analysis = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  clientId: 'c1',
  status: 'draft',
  createdBy: ADVISER,
  createdAt: '2026-03-01T08:00:00Z',
  updatedAt: '2026-03-04T08:00:00Z',
  ...over,
});
const published = { status: 'published', publishedAt: '2026-03-06T09:00:00Z' };
type Row = Record<string, unknown>;
const report = async (query = ''): Promise<Row[]> => {
  const response = await get('/clients/fna-completion' + query);
  expect(response.status).toBe(200);
  return ((await response.json()) as { rows: Row[] }).rows;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(new Date('2026-03-11T08:00:00Z'));
  kvStore.clear();
  kvStore.set('user_profile:c1:personal_info', { firstName: 'Testa', lastName: 'Client' });
  kvStore.set(`personnel:profile:${ADVISER}`, { firstName: 'Ada', lastName: 'Adviser' });
  kvStore.set('risk_planning_fna:r1', analysis('r1', published));
  // Publishing keeps a copy under `:latest` and the ids under `:list`.
  kvStore.set('risk_planning_fna:c1:latest', analysis('r1', published));
  kvStore.set('risk_planning_fna:c1:list', ['r1']);
  kvStore.set('medical-fna:client_c1_v1', analysis('client_c1_v1'));
  kvStore.set('medical-fna:client:c1:m2', analysis('m2'));
  kvStore.set('retirement_fna:t1', analysis('t1', { status: 'archived' }));
  kvStore.set('investment-ina:client:c1:i1', analysis('i1'));
  kvStore.set(
    'tax-planning-fna:client:c1:x1',
    analysis('x1', { status: 'published', createdBy: 'Adviser', adviserId: ADVISER }),
  );
  kvStore.set('estate-planning-fna:client:c1:e1', analysis('e1'));
});
afterEach(() => vi.useRealTimers());

describe('the FNA completion report', () => {
  it('lists every saved analysis once, with the names behind the ids', async () => {
    const rows = await report();
    expect(rows.map((row) => [row['FNA ID'], row.Type, row.Status])).toEqual([
      ['r1', 'Risk Planning', 'Published'],
      ['m2', 'Medical Aid', 'Draft'],
      ['client_c1_v1', 'Medical Aid', 'Draft'],
      ['t1', 'Retirement Planning', 'Archived'],
      ['i1', 'Investment Analysis', 'Draft'],
      ['x1', 'Tax Planning', 'Published'],
      ['e1', 'Estate Planning', 'Draft'],
    ]);
    expect(Object.keys(rows[0])).toEqual(REPORT_SOURCES['fna-completion'].columns);
    expect(rows[0]).toMatchObject({
      'Client Name': 'Testa Client',
      Adviser: 'Ada Adviser',
      'Published Date': '2026/03/06',
      'Days to Complete': 5,
    });
    expect(rows[5].Adviser).toBe('Ada Adviser');
  });

  it('counts the days of an analysis that is still being worked on, not of an archived one', async () => {
    const rows = await report();
    expect(rows[1]['Days to Complete']).toBe('10 (in progress)');
    expect(rows[3]['Days to Complete']).toBe('');
  });

  it('keeps to the chosen dates', async () => {
    kvStore.set('retirement_fna:t2', analysis('t2', { createdAt: '2026-02-10T08:00:00Z' }));
    expect(await report('?startDate=2026-02-01&endDate=2026-02-28')).toHaveLength(1);
  });
});

it('counts the same analyses in the practice totals', async () => {
  expect(await service.getFNAReport()).toMatchObject({
    total: 7,
    byStatus: [
      { status: 'published', count: 2 },
      { status: 'draft', count: 4 },
      { status: 'archived', count: 1 },
    ],
  });
});
