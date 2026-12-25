import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ScheduledActions } from '../ScheduledActions';
import { getStatusBadge } from '../historyStatusBadge';
import type { ActivityLogEntry } from '../../types';

const cancelCampaign = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
vi.mock('../../api', () => ({ communicationApi: { cancelCampaign } }));
let canSend = false;
vi.mock('../../../personnel', () => ({
  useCurrentUserPermissions: () => ({
    canDo: (area: string, action: string) =>
      canSend && area === 'communication' && action === 'send',
  }),
}));

const log: ActivityLogEntry = {
  id: 'campaign-1',
  timestamp: new Date('2026-06-01T08:00:00Z'),
  userId: 'u1',
  userName: 'Cedar Example',
  channel: 'email',
  recipientType: 'group',
  recipientCount: 4,
  messagePreview: 'Retirement review',
  attachmentCount: 0,
  status: 'scheduled',
  origin: 'campaign',
  scheduling: {
    type: 'scheduled',
    isRecurring: true,
    recurringFrequency: 'weekly',
    endCondition: 'after_occurrences',
    endOccurrences: 3,
  },
};

it('shows the repeat limit but hides cancellation without send permission', () => {
  canSend = false;
  render(<ScheduledActions log={log} onCancelled={vi.fn()} />);
  expect(screen.getByText('Repeats weekly, 3 times in total')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Cancel this message' })).toBeNull();
});

it('keeps a series on dismissal and on failed cancellation, then allows a retry', async () => {
  canSend = true;
  cancelCampaign.mockRejectedValueOnce(new Error('Please retry')).mockResolvedValueOnce(undefined);
  const onCancelled = vi.fn();
  render(<ScheduledActions log={log} onCancelled={onCancelled} />);
  const open = () => fireEvent.click(screen.getByRole('button', { name: 'Cancel this message' }));
  const confirm = () => fireEvent.click(screen.getByRole('button', { name: 'Cancel message' }));
  open();
  expect(screen.getByText(/will not repeat again/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
  expect(cancelCampaign).not.toHaveBeenCalled();
  open();
  confirm();
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Please retry'));
  expect(onCancelled).not.toHaveBeenCalled();
  expect(toast.success).not.toHaveBeenCalled();
  open();
  confirm();
  await waitFor(() => expect(onCancelled).toHaveBeenCalledOnce());
  expect(cancelCampaign.mock.calls).toEqual([[log.id], [log.id]]);
});

it('distinguishes terminal rejection, partial delivery and a failed send in history', () => {
  render(
    <>
      {['rejected', 'partial', 'failed'].map((status) => (
        <div key={status}>{getStatusBadge(status)}</div>
      ))}
    </>,
  );
  expect(screen.getByText('Rejected')).toBeTruthy();
  expect(screen.getByText('Partially delivered')).toBeTruthy();
  expect(screen.getByText('Failed')).toBeTruthy();
});
