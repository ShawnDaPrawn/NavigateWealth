/**
 * "Download schedule" is offered only once everything the schedule states has
 * loaded: a click while the needs analyses are still on their way would issue
 * "Not reviewed" for a reviewed client.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { HomePlan } from '@/components/portal/home/homePlan';
import { ScheduleDownload } from '../ScheduleDownload';
import type { OverviewForSchedule } from '../scheduleModel';

const plan: HomePlan = {
  areas: [],
  reviewedCount: 0,
  state: 'none',
  retirement: { reviewed: false, saved: 0, monthlyIn: 0 },
  lifeCover: 0,
};

const overview = (over: Partial<OverviewForSchedule> = {}): OverviewForSchedule => ({
  policiesByCategory: {},
  fnaResultsMap: {},
  fnaStatuses: [{ key: 'risk', status: 'published' }],
  ...over,
});

const button = () => screen.getByRole<HTMLButtonElement>('button');

describe('ScheduleDownload', () => {
  it('waits for the overview before it can be pressed', () => {
    render(<ScheduleDownload clientName="Client" holdings={[]} plan={null} overview={null} />);
    expect(button().disabled).toBe(true);
    expect(button().textContent).toBe('Loading your plan');
  });

  it('is not made when the policies or the profile could not be read', () => {
    // The page lists the policies from another request, so the schedule beside
    // them was issued with no policies, no premiums and no cover.
    render(
      <ScheduleDownload
        clientName="Client"
        holdings={[]}
        plan={null}
        overview={overview({ loadError: new Error('offline') })}
      />,
    );
    expect(button().disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toBe(
      'Your plan could not be loaded, so your schedule cannot be made yet. Try again later.',
    );
  });

  it('can be pressed once everything has loaded', () => {
    render(
      <ScheduleDownload clientName="Client" holdings={[]} plan={plan} overview={overview()} />,
    );
    expect(button().disabled).toBe(false);
    expect(button().textContent).toBe('Download schedule');
  });
});
