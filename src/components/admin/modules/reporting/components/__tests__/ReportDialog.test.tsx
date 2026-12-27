import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ReportDialog } from '../ReportDialog';
import type { Report } from '../../types';

afterEach(cleanup);

function open(report: Partial<Report>) {
  const onRun = vi.fn();
  render(
    <ReportDialog
      open
      onOpenChange={vi.fn()}
      report={{ name: 'A report', description: 'What is in it', ...report } as Report}
      onRun={onRun}
    />,
  );
  return onRun;
}

describe('ReportDialog', () => {
  it('sends the date range of a report that can be cut by date', () => {
    const onRun = open({ id: 'applications-pipeline' });
    fireEvent.click(screen.getByRole('button', { name: 'Last 30 days' }));
    fireEvent.click(screen.getByRole('button', { name: 'Run report' }));
    expect(onRun.mock.calls[0][0].parameters).toEqual({
      startDate: expect.stringMatching(/^\d{4}-\d\d-\d\d$/),
      endDate: expect.stringMatching(/^\d{4}-\d\d-\d\d$/),
    });
  });

  it.each([
    { id: 'compliance-audit' },
    { id: 'lifecycle-audit' },
    { id: 'saved-1', custom: true, dataSource: 'personal-clients' as const },
  ])('does not offer a date range the export would ignore (%j)', (report) => {
    open(report);
    expect(screen.queryByRole('button', { name: 'Last 30 days' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Run report' })).toBeDefined();
  });
});
