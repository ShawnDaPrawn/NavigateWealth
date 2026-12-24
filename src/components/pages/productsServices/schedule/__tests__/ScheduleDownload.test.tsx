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
  fnaStatuses: [{ key: 'risk', status: 'published', loading: false }],
  ...over,
});

const button = () => screen.getByRole<HTMLButtonElement>('button');

describe('ScheduleDownload', () => {
  it('waits for the needs analyses before it can be pressed', () => {
    render(
      <ScheduleDownload
        clientName="Client"
        holdings={[]}
        plan={plan}
        overview={overview({
          fnaStatuses: [{ key: 'risk', status: 'not_started', loading: true }],
        })}
      />,
    );
    expect(button().disabled).toBe(true);
    expect(button().textContent).toBe('Loading your plan');
  });

  it('says so, and stays off, when the needs analyses could not be loaded', () => {
    render(
      <ScheduleDownload
        clientName="Client"
        holdings={[]}
        plan={plan}
        overview={overview({
          fnaStatuses: [{ key: 'risk', status: 'not_started', loading: true }],
          fnaFailed: true,
        })}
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

it('does not issue a zero schedule if the summary arrives but another required read fails', () => {
  let retries = 0;
  const props = {
    clientName: 'Client',
    holdings: [
      {
        id: 'L1',
        category: 'life',
        provider: 'Provider',
        product: 'Life',
        policyNumber: 'L1',
        value: 1500000,
        premium: 800,
        status: 'Active',
      },
    ],
    onRetry: () => {
      retries++;
    },
  };
  const { rerender } = render(
    <ScheduleDownload
      {...props}
      plan={null}
      overview={overview({ loadError: new Error('Policies unavailable') })}
    />,
  );
  const download = () =>
    screen.getByRole<HTMLButtonElement>('button', { name: 'Download schedule' });
  expect(download().disabled).toBe(true);
  expect(screen.getByRole('alert').textContent).toContain('your schedule cannot be made');
  screen.getByRole('button', { name: 'Try again' }).click();
  expect(retries).toBe(1);
  rerender(
    <ScheduleDownload
      {...props}
      plan={plan}
      overview={overview({ loadError: new Error('Schemas unavailable') })}
    />,
  );
  expect(download().disabled).toBe(true);
  rerender(<ScheduleDownload {...props} plan={plan} overview={overview()} />);
  expect(download().disabled).toBe(false);
  expect(screen.queryByRole('alert')).toBeNull();
});
