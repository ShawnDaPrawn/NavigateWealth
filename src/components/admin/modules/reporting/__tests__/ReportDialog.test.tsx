import { render, screen, fireEvent } from '@testing-library/react';
import { it, expect, vi, afterEach } from 'vitest';
import { ReportDialog } from '../components/ReportDialog';
import type { Report } from '../types';
const report: Report = {
  id: 'applications-pipeline',
  name: 'Test',
  description: 'Export',
  parameters: {},
  outputs: ['csv'],
  category: 'activity',
  createdAt: '2026-01-01',
};
afterEach(() => vi.useRealTimers());
it('uses seven inclusive South African days across a year boundary', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-31T22:15:00Z'));
  const run = vi.fn();
  render(<ReportDialog open report={report} onRun={run} onOpenChange={vi.fn()} />);
  fireEvent.click(screen.getByText('Last 7 days'));
  fireEvent.click(screen.getByText('Run report'));
  expect(run.mock.calls[0][0].parameters).toEqual({
    startDate: '2026-12-26',
    endDate: '2027-01-01',
  });
});
it('does not offer or silently send old date parameters for a snapshot', () => {
  const run = vi.fn();
  render(
    <ReportDialog
      open
      report={{
        ...report,
        id: 'clients',
        parameters: { startDate: '2018-01-01', endDate: '2018-01-06', format: 'csv' },
      }}
      onRun={run}
      onOpenChange={vi.fn()}
    />,
  );
  expect(screen.queryByText('Last 7 days')).toBeNull();
  expect(screen.getByText(/current snapshot/)).toBeTruthy();
  fireEvent.click(screen.getByText('Run report'));
  expect(run.mock.calls[0][0].parameters).toEqual({ format: 'csv' });
});
