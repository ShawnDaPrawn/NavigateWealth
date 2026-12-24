/**
 * "Download my report" is offered only once everything the report states has
 * loaded: a click while the needs analyses are still on their way would issue
 * "Not reviewed" for a reviewed client.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { HomePlan } from '../../home/homePlan';
import { ReportDownload } from '../ReportDownload';
import type { OverviewForReport } from '../reportModel';

const plan: HomePlan = {
  areas: [],
  reviewedCount: 0,
  state: 'none',
  retirement: { reviewed: false, saved: 0, monthlyIn: 0 },
  lifeCover: 0,
};

const overview = (over: Partial<OverviewForReport> = {}): OverviewForReport => ({
  policiesByCategory: {},
  fnaResultsMap: {},
  fnaStatuses: [{ key: 'risk', status: 'published', loading: false }],
  netWorth: 0,
  totalAssets: 0,
  totalLiabilities: 0,
  totalAllPremiums: 0,
  ...over,
});

const button = () => screen.getByRole<HTMLButtonElement>('button');

describe('ReportDownload', () => {
  it('waits for the needs analyses, as well as the holdings, before it can be pressed', () => {
    render(
      <ReportDownload
        clientName="Client"
        holdings={[]}
        plan={plan}
        overview={overview({
          fnaStatuses: [{ key: 'risk', status: 'not_started', loading: true }],
        })}
        ready
      />,
    );
    expect(button().disabled).toBe(true);
    expect(button().textContent).toBe('Loading your plan');
  });

  it('says so, and stays off, when the needs analyses could not be loaded', () => {
    render(
      <ReportDownload
        clientName="Client"
        holdings={[]}
        plan={plan}
        overview={overview({
          fnaStatuses: [{ key: 'risk', status: 'not_started', loading: true }],
          fnaFailed: true,
        })}
        ready
      />,
    );
    expect(button().disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toBe(
      'Your plan could not be loaded, so your report cannot be made yet. Try again later.',
    );
  });

  it('stays off when one needs analysis could not be loaded, though the rest came back', () => {
    render(
      <ReportDownload
        clientName="Client"
        holdings={[]}
        plan={plan}
        overview={overview({
          fnaStatuses: [
            { key: 'risk', status: 'published', loading: false },
            { key: 'retirement', status: 'error', loading: false },
          ],
        })}
        ready
      />,
    );
    expect(button().disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toBe(
      'Your plan could not be loaded, so your report cannot be made yet. Try again later.',
    );
  });

  it('can be pressed once the holdings and the analyses have loaded', () => {
    render(
      <ReportDownload clientName="Client" holdings={[]} plan={plan} overview={overview()} ready />,
    );
    expect(button().disabled).toBe(false);
    expect(button().textContent).toBe('Download my report');
  });
});

it('blocks a report when a primary financial input failed even though holdings are available', () => {
  render(
    <ReportDownload
      clientName="Client"
      holdings={[]}
      plan={plan}
      overview={overview({ loadError: new Error('Definitions unavailable') })}
      ready
    />,
  );
  expect(button().disabled).toBe(true);
  expect(screen.getByRole('alert').textContent).toContain('your report cannot be made');
});
