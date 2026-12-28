/**
 * The record-page Overview's attention card and plan at phone width, and the
 * grouping that keeps them short (found in the browser check: six identical
 * "Start a ... FNA" rows, and each cover shortfall listed twice, once here
 * and once in "The plan").
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { AttentionCard } from '@/components/admin/modules/client-management/components/overview/AttentionCard';
import { ClientRail } from '@/components/admin/modules/client-management/components/overview/ClientRail';
import type { ClientOverviewData } from '@/components/admin/modules/client-management/components/clientOverview/useClientOverviewData';
import { overviewFigures } from '@/components/admin/modules/client-management/components/clientOverview/recordSummary';
import {
  type ActionItem,
  NO_ESTATE_PLAN,
} from '@/components/admin/modules/client-management/components/clientOverview/actionItems';

const item = (over: Partial<ActionItem>): ActionItem => ({
  id: 'x',
  priority: 'urgent',
  category: 'coverage',
  title: 'Life Cover — falling short',
  detail: 'Sitting at R 3 000 000 against a recommendation of R 6 000 000.',
  icon: () => null,
  ...over,
});

describe('record Overview attention card', () => {
  it('names the cover shortfalls of a priority once and points to the plan', () => {
    render(
      <AttentionCard
        items={[
          item({ id: 'gap-life-cover' }),
          item({ id: 'gap-disability-cover', title: 'Disability Cover — falling short' }),
          item({ id: 'gap-income-protection', title: 'Income Protection — falling short' }),
        ]}
        actionFor={() => ({ label: 'Open policy details', run: vi.fn() })}
      />,
    );
    const card = screen.getByRole('region', { name: 'Needs attention' });
    expect(
      within(card).getByText(
        'Life cover, disability cover and income protection are short of the recommendation',
      ),
    ).toBeTruthy();
    expect(within(card).getAllByRole('button', { name: /Open policy details/ })).toHaveLength(1);
    expect(within(card).getByText('1 to act on')).toBeTruthy();
  });

  it('keeps one shortfall as it is, and gives its text a line of its own on a phone', () => {
    render(<AttentionCard items={[item({ id: 'gap-life-cover' })]} />);
    const title = screen.getByText('Life Cover — falling short');
    expect(title.parentElement?.className).toContain('basis-[260px]');
  });

  it('does not call an estate plan that is not on record short of a figure', () => {
    const missing = item({
      id: NO_ESTATE_PLAN,
      priority: 'attention',
      title: 'We have no estate plan on record for you',
    });
    const short = item({ id: 'gap-severe-illness-cover', priority: 'attention' });
    render(<AttentionCard audience="client" items={[short, missing]} />);
    expect(
      screen.getByText('Your severe illness cover is short of what your plan recommends'),
    ).toBeTruthy();
    expect(screen.getByText('We have no estate plan on record for you')).toBeTruthy();
  });

  it('words a lone shortfall in retirement savings as one says it', () => {
    render(<AttentionCard audience="client" items={[item({ id: 'gap-retirement-savings' })]} />);
    expect(
      screen.getByText('Your retirement savings are short of what your plan recommends'),
    ).toBeTruthy();
  });

  it('says plainly when nothing is urgent', () => {
    render(<AttentionCard items={[]} />);
    expect(screen.getByText('Nothing urgent')).toBeTruthy();
    expect(screen.getByText('All clear')).toBeTruthy();
  });
});

describe('record Overview figures', () => {
  it('keeps "R" with its amount', () => {
    const figures = overviewFigures({
      netWorth: 3_180_000,
      totalAssets: 4_820_000,
      totalLiabilities: 1_640_000,
      portfolioValue: 2_310_000,
      monthlyPremiums: 9_480,
      policyCount: 7,
      grossMonthly: 95_000,
      premiumToIncomeRatio: 10,
      healthScore: 72,
      healthLabel: 'Fair',
    });
    for (const figure of figures) {
      expect(figure.value).not.toMatch(/R /);
      expect(figure.meta).not.toMatch(/R /);
    }
  });
});

describe('record Overview rail', () => {
  it('says in words that an activity failed, not only with a red dot', () => {
    const failed = {
      id: 'e1',
      type: 'password_change',
      label: 'Password changed',
      timestamp: '2026-12-15T07:02:00Z',
      icon: () => null,
      iconColor: '',
      success: false,
    };
    const overview = {
      p: null,
      age: null,
      totalAssets: 0,
      totalLiabilities: 0,
      totalMonthlyDebt: 0,
      documentChecklist: [],
      enrichedActivityEvents: [failed],
      visibleEvents: [failed],
      loadingActivity: false,
      activityExpanded: false,
      setActivityExpanded: vi.fn(),
    } as unknown as ClientOverviewData;
    render(<ClientRail overview={overview} />);
    const activity = screen.getByRole('region', { name: 'Recent activity' });
    const event = within(activity).getByRole('listitem');
    expect(within(event).getByText('Failed')).toBeTruthy();
  });
});
