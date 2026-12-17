/**
 * Phone-width layout of the record-page Overview parts (found in the browser
 * check at 360px: "R" broke from its amount, and the action titles were
 * squeezed to a word a line beside the pill and the button).
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import {
  NeedsDoingCard,
  OverviewFiguresStrip,
} from '@/components/admin/modules/client-management/components/overview/RecordOverviewParts';
import { overviewFigures } from '@/components/admin/modules/client-management/components/clientOverview/recordSummary';
import type { ActionItem } from '@/components/admin/modules/client-management/components/clientOverview/actionItems';

describe('record Overview parts at phone width', () => {
  it('keeps "R" with its amount in the key figures', () => {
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
    render(<OverviewFiguresStrip figures={figures} />);
    const strip = screen.getByRole('region', { name: 'Key figures' });
    const value = [...strip.querySelectorAll('dd')].find(
      (dd) => dd.textContent === figures[0].value,
    );
    if (!value) throw new Error('net worth value not shown');
    expect(value.className).toContain('whitespace-nowrap');
  });

  it('gives an action its own line before the pill and button squeeze it', () => {
    const item: ActionItem = {
      id: 'a',
      priority: 'urgent',
      category: 'coverage',
      title: 'Life cover shortfall of R 1 800 000',
      detail: 'R 4 200 000 in place against R 6 000 000 recommended.',
      icon: () => null,
    };
    render(<NeedsDoingCard items={[item]} actionFor={() => ({ label: 'Open', run: vi.fn() })} />);
    const title = screen.getByText(item.title);
    // The text block asks for 240px before it shares a line, as in the board.
    expect(title.parentElement?.className).toContain('basis-[240px]');
  });
});
