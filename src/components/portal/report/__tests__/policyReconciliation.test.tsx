/** Current policies through the real overview, plan, schedule and report. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/utils/api';
import {
  PlanMeasuredRow,
  planRowsFor,
  type Client,
} from '../../../admin/modules/client-management';
import { useClientPlanAndOverview } from '../../home/useClientPlan';
import { buildSchedule } from '../../../pages/productsServices/schedule/scheduleModel';
import { buildSchedulePdf } from '../../../pages/productsServices/schedule/schedulePdf';
import { buildReport } from '../reportModel';
import { buildReportPdf } from '../reportPdf';

const client: Client = {
  id: 'test-client',
  preferredName: 'Test',
  firstName: 'Test',
  lastName: 'Client',
  email: 'test@example.com',
  accountStatus: 'approved',
  applicationStatus: 'approved',
  accountType: 'personal',
  createdAt: '2026-08-01',
  deleted: false,
  suspended: false,
};
const schemas = {
  risk_planning: { fields: [{ id: 'rp_2', keyId: 'risk_life_cover' }] },
  medical_aid: {
    fields: [
      { id: 'ma_2', keyId: 'medical_aid_plan_type' },
      { id: 'covered', keyId: 'medical_aid_dependents' },
    ],
  },
  employee_benefits_retirement: {
    fields: [
      { id: 'eb_ret_5', keyId: 'eb_retirement_contribution_employee' },
      { id: 'eb_ret_6', keyId: 'eb_retirement_contribution_employer' },
    ],
  },
  retirement_post: {
    fields: [
      { id: 'ret_post_3', keyId: 'retirement_fund_value' },
      { id: 'ret_post_6', name: 'Income Amount' },
    ],
  },
};

afterEach(() => {
  vi.restoreAllMocks();
});

async function load(
  overrides: {
    life?: number;
    recordedLife?: number;
    employee?: number;
    covered?: string | number;
    projected?: number;
  } = {},
) {
  const policies = [
    { categoryId: 'risk_planning', data: { rp_2: overrides.life ?? 500_000 } },
    { categoryId: 'risk_planning', data: { rp_2: 5_000_000, rp_purpose: 'key_person' } },
    { categoryId: 'medical_aid', data: { ma_2: 'Saver', covered: overrides.covered } },
    {
      categoryId: 'employee_benefits_retirement',
      data: { eb_ret_5: overrides.employee ?? 0, eb_ret_6: 3000 },
    },
    { categoryId: 'retirement_post', data: { ret_post_3: 2_400_000, ret_post_6: 18_000 } },
  ].map((p, i) => ({
    ...p,
    id: String(i),
    providerName: 'Test provider',
    updatedAt: '2026-10-01',
  }));
  const projectedCapital = overrides.projected ?? 9_960_000;
  const batch = [
    {
      key: 'risk',
      data: {
        finalNeeds: [
          {
            riskType: 'life',
            existingCoverTotal: overrides.recordedLife ?? 3_000_000,
            grossNeed: 3_000_000,
            netShortfall: 3_000_000 - (overrides.recordedLife ?? 3_000_000),
          },
        ],
      },
    },
    { key: 'medical', data: { results: { msaRecommended: false } } },
    {
      key: 'retirement',
      data: {
        results: {
          requiredCapital: 10_000_000,
          projectedCapital,
          capitalShortfall: 10_000_000 - projectedCapital,
          hasShortfall: projectedCapital < 10_000_000,
          requiredAdditionalContribution: 160,
        },
      },
    },
  ].map((entry) => ({ ...entry, status: 'published' }));
  vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
    if (url.startsWith('/integrations/policies?')) return { policies } as never;
    if (url.startsWith('/integrations/schemas/batch')) return { schemas } as never;
    if (url.startsWith('/fna/batch-status/')) return { success: true, data: batch } as never;
    if (url.includes('profile/personal-info'))
      return {
        success: true,
        data: {
          familyMembers: [{ isFinanciallyDependent: true }, { isFinanciallyDependent: true }],
        },
      } as never;
    if (url.startsWith('/security/')) return { success: true, logs: [] } as never;
    throw new Error(url);
  });
  const query = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const hook = renderHook(() => useClientPlanAndOverview(client), {
    wrapper: ({ children }) => <QueryClientProvider client={query}>{children}</QueryClientProvider>,
  });
  await waitFor(() => expect(hook.result.current.plan?.reviewedCount).toBe(3));
  const { overview, plan } = hook.result.current;
  if (!overview || !plan || overview.loadError) throw new Error('Failed to read the overview');
  const input = {
    overview,
    plan,
    holdings: [],
    clientName: 'Test Client',
    now: new Date('2026-12-24'),
  };
  hook.unmount();
  query.clear();
  return { overview, plan, report: buildReport(input), schedule: buildSchedule(input) };
}

it('keeps undated publications visible on the report cover and overview', async () => {
  const { report } = await load();
  expect(report.lastReviewed).toBeUndefined();
  expect(report.hasPublishedReview).toBe(true);
  expect(report.glance.caption).toContain('review date is unavailable');
  const pdf = (await buildReportPdf(report)).output();
  expect(pdf).toContain('Date unavailable');
  expect(pdf).not.toContain('No needs analysis published');
});

it('flags cover bought after an assessment recorded zero instead of repeating the entire shortfall', async () => {
  const { plan, report, schedule } = await load({ life: 1_000_000, recordedLife: 0 });
  expect(plan.areas[0].status).toBe('review');
  expect(report.cover[1].value).toBe('R1,000,000');
  expect(report.cover[1].sub).not.toContain('R3,000,000 short');
  expect(schedule.sections[0].tables[0].foot[1][2].sub).toBe('Review cover');
});

it('flags a stale life assessment throughout Home, the schedule and the report (NW-122)', async () => {
  const { overview, plan, report, schedule } = await load();
  expect(plan.areas[0].status).toBe('review');
  expect(planRowsFor(overview, 'client')[0]).toMatchObject({ status: 'review', coverRatio: 1 / 6 });
  expect(report.cover[1]).toMatchObject({ value: 'R500,000', tone: 'warn' });
  expect(report.glance.areas[0].status.text).toBe('Review');
  expect(schedule.sections[0].tables[0].foot[1][2].sub).toBe('Review cover');
  const pdf = (await buildReportPdf(report)).output();
  expect(pdf).toContain('Review cover');
  expect(pdf).not.toMatch(/Meets your need|Your life cover meets|\(Covered\)/);
});

// Found checking Home at phone and desktop widths. The meter, review
// message and health indicators must agree with the two documents.
it('displays the current personal cover and keeps the remaining gap visible on Home', async () => {
  const { overview } = await load();
  const rows = planRowsFor(overview, 'client');
  const life = rows.find((row) => row.need === 'Life cover')!;
  const retirement = rows.find((row) => row.need === 'Retirement')!;
  const { container } = render(
    <ul>
      <PlanMeasuredRow row={life} />
      <PlanMeasuredRow row={retirement} />
    </ul>,
  );
  expect.soft(container.textContent).not.toContain('No gap');
  expect
    .soft(container.querySelectorAll('[role="img"]')[1].getAttribute('aria-label'))
    .toContain('99.6%');
  expect
    .soft(overview.kpiValues.find((k) => k.id === 'insurance_coverage'))
    .toMatchObject({ displayValue: '16.7%', status: 'gap' });
  expect
    .soft(overview.kpiValues.find((k) => k.id === 'retirement_progress')?.displayValue)
    .toBe('99.6%');
  expect(overview.actionItems).toContainEqual(
    expect.objectContaining({ category: 'fna', title: 'Review your life cover' }),
  );
});

it('keeps matching cover and genuine employee payments, without counting the employer share (NW-123)', async () => {
  const { report, schedule } = await load({ life: 3_000_000, employee: 1_500 });
  expect(report.cover[1]).toMatchObject({ sub: 'Meets your need', tone: 'covered' });
  expect(report.cover[3].value).toBe('R1,500');
  expect(schedule.totals.premiums).toBe(1_500);
  expect(schedule.sections[1].tables[0].rows[1][5]).toMatchObject({
    text: 'R1,500',
    sub: 'Employer pays R3,000',
  });
});

it('shows the standard annuity payment as income, with nothing due for the employer-funded pension (NW-123, NW-125)', async () => {
  const { report, schedule } = await load();
  expect(report.cover[3].value).toBe('R0');
  expect(schedule.totals.premiums).toBe(0);
  expect(schedule.sections[1].tables[0].rows[0][5]).toMatchObject({
    text: 'R18,000',
    sub: 'paid to you a month',
  });
  expect((await buildSchedulePdf(schedule)).output()).toContain('R18,000');
  expect((await buildReportPdf(report)).output()).toContain('R18,000');
});

it.each([
  [0, 'Saver, you.'],
  ['1', 'Saver, you and 1 dependant.'],
  ['', 'Saver.'],
  [-1, 'Saver.'],
] as const)(
  'uses the scheme count %s instead of the two financial dependants (NW-124)',
  async (covered, where) => {
    const { report, overview } = await load({ covered });
    expect(overview.profile?.familyMembers).toHaveLength(2);
    expect(report.glance.areas[1].where).toBe(where);
  },
);

it.each([
  [9_960_000, '99.6% on course', 'short'],
  [9_999_999, 'over 99.9%', 'short'],
  [10_000_000, '100% on course', 'covered'],
] as const)(
  'uses unrounded capital to measure retirement progress at %s (NW-126)',
  async (projected, value, tone) => {
    const { report } = await load({ projected });
    expect(report.cover[2]).toMatchObject({ value, tone });
    const pdf = (await buildReportPdf(report)).output();
    expect(pdf).toContain(`(${value}) Tj`);
    if (tone === 'short') expect(pdf).not.toContain('100%');
  },
);
