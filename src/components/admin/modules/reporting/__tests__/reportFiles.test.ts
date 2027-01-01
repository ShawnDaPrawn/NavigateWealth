// @vitest-environment jsdom
/** What lands in the downloads folder when a report is run, and when it is asked for again. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const getReportData = vi.hoisted(() => vi.fn());
vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  reportingApi: { getReportData },
}));

import { executeReport, redownloadReport } from '../utils';
import type { Report } from '../types';

const saved: { name: string; file: Blob }[] = [];
const files = new Map<string, Blob>();
const heading = async (file: Blob) => {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());
  return [2, 3].map((row) => workbook.worksheets[0].getRow(row).getCell(1).text);
};

beforeEach(() => {
  // Half past twelve at night in South Africa: the 29th here, the 28th in UTC.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T22:30:00Z') });
  saved.length = 0;
  getReportData.mockResolvedValue([{ 'Applicant Name': 'Testa Client' }]);
  vi.stubGlobal(
    'URL',
    Object.assign(URL, {
      createObjectURL: (file: Blob) => {
        const url = `blob:${files.size}`;
        files.set(url, file);
        return url;
      },
      revokeObjectURL: (url: string) => files.delete(url),
    }),
  );
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push({ name: this.download, file: files.get(this.href)! });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const run = async (report: Partial<Report>, runId = 'run-1') => {
  const onError = vi.fn();
  await executeReport(report as Report, runId, {
    onProgress: () => {},
    onComplete: () => {},
    onError,
  });
  expect(onError).not.toHaveBeenCalled();
};

it('names the file of a saved report after the report, and by the day here', async () => {
  await run({ id: 'applications-pipeline', name: 'Applications Pipeline' });
  await run({
    id: 'e4595634-e896-4c4e-89aa-cdc0948de469',
    name: 'Who waits: "Q4"',
    dataSource: 'applications-pipeline',
    custom: true,
  });
  expect(saved.map(({ name }) => name)).toEqual([
    'applications-pipeline_2026-12-29.xlsx',
    'Who waits Q4_2026-12-29.xlsx',
  ]);
});

it('gives the same file again, with its name and the time of its figures', async () => {
  await run({ id: 'compliance-audit', name: 'POPIA / FAIS Compliance Audit' });
  vi.setSystemTime(new Date('2026-12-29T09:00:00Z'));
  expect(await redownloadReport('run-1')).toBe(true);
  expect(saved[1].name).toBe(saved[0].name);
  expect(await heading(saved[1].file)).toEqual(await heading(saved[0].file));
  expect(await heading(saved[1].file)).toEqual([
    'POPIA / FAIS Compliance Audit',
    expect.stringMatching(/^Generated 2[89] Dec 2026, \d\d:30 \| 1 row \| Reporting module$/),
  ]);
  expect(await redownloadReport('never-run')).toBe(false);
});
