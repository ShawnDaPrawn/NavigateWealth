import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { FileText, Upload, Calculator } from 'lucide-react';
import { ServicePageLayout, type ServicePageAction } from '../ServicePageLayout';
import type { AreaSection } from '../servicePageView';
import type { PlanRow } from '../../admin/modules/client-management';
import type { PlanArea } from '../../portal/home/homePlan';

vi.mock('../../admin/modules/client-management', () => ({
  PlanMeasuredRow: ({ row }: { row: { need: string } }) => <li>{row.need} measured</li>,
}));

const SCHEMA = [
  { id: 'rp_1', name: 'Policy Number', type: 'text' },
  { id: 'rp_2', name: 'Life Cover', type: 'currency' },
  { id: 'rp_6', name: 'Premium', type: 'currency' },
];

const HELD: AreaSection = {
  id: 'risk_planning',
  title: 'Your policies',
  schema: SCHEMA,
  policies: [
    {
      id: 'p1',
      providerName: 'Discovery Life',
      data: { rp_1: '5100482217', rp_2: 3000000, rp_6: 1480 },
    },
  ],
};

const NOT_REVIEWED = {
  id: 'risk',
  title: 'Protection',
  status: 'not-reviewed',
  headline: 'Life cover R3,000,000',
} as PlanArea;

const actions = (review = vi.fn()): ServicePageAction[] => [
  { label: 'Needs analysis', icon: Calculator, onClick: review, primary: true },
  { label: 'Get a quote', icon: FileText, onClick: vi.fn() },
  { label: 'Submit a claim', icon: Upload, onClick: vi.fn() },
];

function renderPage(props: Partial<Parameters<typeof ServicePageLayout>[0]> = {}) {
  const onOpenPolicy = vi.fn();
  render(
    <MemoryRouter>
      <ServicePageLayout
        title="Risk management"
        description="Your cover."
        sections={[HELD]}
        onOpenPolicy={onOpenPolicy}
        quickActions={actions()}
        insights={[]}
        measured={[]}
        planArea={NOT_REVIEWED}
        {...props}
      />
    </MemoryRouter>,
  );
  return { onOpenPolicy };
}

describe('ServicePageLayout', () => {
  it('heads the page with the area, a way back to Policies, and the main action last', () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Risk management' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Policies' }).getAttribute('href')).toBe(
      '/products-services-dashboard',
    );
    const labels = ['Get a quote', 'Submit a claim', 'Needs analysis'];
    const buttons = labels.map((name) => screen.getByRole('button', { name }));
    expect(buttons.map((b) => b.textContent)).toEqual(labels);
    for (const b of buttons) expect(b.className).toContain('min-h-[44px]');
  });

  it('lists each policy as one row that opens it', () => {
    const { onOpenPolicy } = renderPage();
    const list = screen.getByRole('list', { name: 'Your policies policies' });
    const row = within(list).getByRole('button', { name: /Open Discovery Life/ });
    expect(row.textContent?.replace(/\u00a0/g, ' ')).toContain('R 3 000 000');
    expect(row.className).toContain('min-h-[44px]');
    fireEvent.click(row);
    expect(onOpenPolicy).toHaveBeenCalledWith(HELD.policies[0]);
  });

  it('shows the figures across the area only when there are at least two', () => {
    renderPage();
    expect(
      screen.getByRole('region', { name: 'Across your risk management policies' }),
    ).toBeTruthy();
  });

  it('leaves out the figures when there is one amount or none', () => {
    renderPage({ sections: [{ ...HELD, policies: [] }] });
    expect(screen.queryByRole('region', { name: /Across your/ })).toBeNull();
    expect(screen.getByText('None held through us')).toBeTruthy();
  });

  it('puts the measured plan in the main column, beside nothing but what is worth a look', () => {
    renderPage({
      measured: [{ need: 'Life cover' } as PlanRow],
      insights: [
        { id: 'a', title: 'Annual Review Approaching', description: 'Soon.', severity: 'medium' },
        { id: 'b', title: 'No Active Risk Cover', description: 'Now.', severity: 'high' },
      ],
    });
    const rail = screen.getByRole('complementary');
    expect(within(rail).queryByText('Against your plan')).toBeNull();
    expect(screen.getByText('Life cover measured')).toBeTruthy();
    const items = within(rail)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(items[0]).toContain('No active risk cover');
    expect(items[1]).toContain('Annual review approaching');
  });

  it('says the area is not reviewed yet in the rail, and leads to the analysis when there is one', () => {
    const review = vi.fn();
    renderPage({ quickActions: actions(review), topContent: <div>analysis</div> });
    const rail = screen.getByRole('complementary');
    expect(within(rail).getByText('Not reviewed yet')).toBeTruthy();
    fireEvent.click(within(rail).getByRole('button', { name: 'Go to your needs analysis' }));
    expect(review).toHaveBeenCalled();
    expect(within(rail).getByText('Nothing needs you here')).toBeTruthy();
  });

  // Codex review on #845: investment goals have no measured row, but the area
  // is reviewed once its analysis is published.
  it('shows an area reviewed without a measured row as reviewed, with its verdict', () => {
    renderPage({
      planArea: {
        ...NOT_REVIEWED,
        id: 'investment',
        status: 'on-track',
        headline: '2 goals on track',
      } as PlanArea,
    });
    const rail = screen.getByRole('complementary');
    expect(within(rail).getByText('Reviewed')).toBeTruthy();
    expect(within(rail).getByText('On track')).toBeTruthy();
    expect(within(rail).getByText('2 goals on track')).toBeTruthy();
    expect(within(rail).queryByText('Not reviewed yet')).toBeNull();
  });

  it('leaves an area outside the plan to the review, with no needs analysis link', () => {
    renderPage({ planArea: undefined, topContent: <div>analysis</div> });
    const rail = screen.getByRole('complementary');
    expect(within(rail).getByText('At your review')).toBeTruthy();
    expect(within(rail).queryByRole('button', { name: 'Go to your needs analysis' })).toBeNull();
  });
});
