/**
 * "Download my report" fetches the funds the policies hold at the click, and
 * still makes the report, saying so, when the fund library cannot be reached.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HomePlan } from '@/components/portal/home/homePlan';
import type { OverviewForReport, Report } from '../reportTypes';

const api = vi.hoisted(() => ({ byIds: vi.fn() }));
vi.mock('@/utils/funds/fundsApi', () => ({ fundsApi: { byIds: api.byIds } }));
const pdf = vi.hoisted(() => ({ save: vi.fn(), build: vi.fn() }));
vi.mock('../reportPdf', () => ({
  buildReportPdf: async (report: Report) => {
    pdf.build(report);
    return { save: pdf.save };
  },
}));

import { ReportDownload } from '../ReportDownload';

const overview = {
  policiesByCategory: {
    investment: [
      {
        id: 'p1',
        providerName: 'Satrix',
        categoryId: 'investment',
        data: {
          funds: {
            asAt: '2026-11-30',
            holdings: [{ fundId: 'f9', name: 'Satrix 40', value: 5_000, contribution: 100 }],
          },
        },
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ],
  },
  fnaResultsMap: {},
  fnaStatuses: [],
  netWorth: 0,
  totalAssets: 0,
  totalLiabilities: 0,
  totalAllPremiums: 0,
  profile: { netMonthlyIncome: 45_000, budgetExpenses: [{ amount: 10_000, category: 'needs' }] },
} as unknown as OverviewForReport;

const plan = {
  areas: [],
  reviewedCount: 0,
  state: 'none',
  retirement: { reviewed: false, saved: 0, monthlyIn: 0 },
  lifeCover: 0,
} as unknown as HomePlan;

beforeEach(() => {
  api.byIds.mockReset();
  pdf.save.mockReset();
  pdf.build.mockReset();
});

function download() {
  render(
    <ReportDownload
      clientName="Thandi Mokoena"
      holdings={[]}
      plan={plan}
      overview={overview}
      policyExpenses={[
        {
          id: 'policy-expense:p1',
          description: 'Example Life',
          detail: 'Life cover premium',
          amount: 1_250,
          category: 'needs',
          source: 'policy',
        },
      ]}
      ready
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Download my report' }));
}

const fundsNotes = (report: Report) =>
  report.sections
    .find((s) => s.title === 'Your funds')
    ?.blocks.flatMap((b) => (b.kind === 'notes' ? b.notes : []))
    .join('\n');

describe('ReportDownload', () => {
  it('asks the fund library for the funds the policies hold, at the click', async () => {
    api.byIds.mockResolvedValue({ funds: [], truncated: false });
    download();
    await waitFor(() => expect(pdf.save).toHaveBeenCalled());
    expect(api.byIds).toHaveBeenCalledWith(['f9']);
  });

  it('adds up the budget with the premiums the platform knows', async () => {
    api.byIds.mockResolvedValue({ funds: [], truncated: false });
    download();
    await waitFor(() => expect(pdf.save).toHaveBeenCalled());
    const report: Report = pdf.build.mock.calls[0][0];
    const table = report.sections
      .find((s) => s.title === 'Your money each month')
      ?.blocks.flatMap((b) => (b.kind === 'table' ? [b.table] : []))[0];
    expect(table?.rows[0][1].text).toBe('R11,250');
  });

  it('still makes the report when the library cannot be reached, and says so', async () => {
    api.byIds.mockRejectedValue(new Error('offline'));
    download();
    await waitFor(() => expect(pdf.save).toHaveBeenCalled());
    expect(fundsNotes(pdf.build.mock.calls[0][0])).toContain(
      'The fund library could not be reached',
    );
  });
});
