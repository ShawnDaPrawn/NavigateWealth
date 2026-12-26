import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { PublishProgressDialog } from '../PublishProgressDialog';
import type { ArticleNotificationJob } from '../../types';

const props = {
  activePublishFailedCount: 0,
  activePublishLastError: null,
  activePublishPendingCount: 0,
  activePublishProcessedCount: 3,
  activePublishProgressPercent: 100,
  activePublishRecipientCount: 3,
  activePublishSentCount: 3,
  activePublishStatus: null,
  closePublishDialog: vi.fn(),
  handlePublishConfirm: vi.fn(),
  isEditMode: false,
  isPublishingNow: false,
  notifySubscribers: false,
  publishActivityStep: 'saving',
  publishCampaign: null,
  publishDialogBusy: false,
  publishInFlight: false,
  publishJob: null,
  setNotifySubscribers: vi.fn(),
  showPublishDialog: true,
} satisfies ComponentProps<typeof PublishProgressDialog>;

beforeEach(() => {
  vi.clearAllMocks();
});
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const escape = () => fireEvent.keyDown(document, { key: 'Escape' });
const job = { id: 'job' } as ArticleNotificationJob;

it('keeps notification opt-in separate from publishing and cancellation', () => {
  render(<PublishProgressDialog {...props} />);
  fireEvent.click(screen.getByRole('checkbox'));
  expect(props.setNotifySubscribers).toHaveBeenCalledWith(true);
  expect(props.handlePublishConfirm).not.toHaveBeenCalled();
  click('Publish now');
  expect(props.handlePublishConfirm).toHaveBeenCalledOnce();
  click('Cancel');
  expect(props.closePublishDialog).toHaveBeenCalledWith(false);
});

it('locks dismissal while saving and distinguishes a new article from an edit', () => {
  const busy = { ...props, publishDialogBusy: true, isPublishingNow: true };
  const { rerender } = render(<PublishProgressDialog {...busy} />);
  expect(screen.getByText('Creating article record')).toBeTruthy();
  expect(screen.getByText('Finalizing publish')).toBeTruthy();
  escape();
  expect(props.closePublishDialog).not.toHaveBeenCalled();
  rerender(
    <PublishProgressDialog {...busy} isEditMode notifySubscribers publishActivityStep="queueing" />,
  );
  expect(screen.getByText('Saving latest article changes')).toBeTruthy();
  expect(screen.getByText('Queueing newsletter delivery')).toBeTruthy();
});

it('lets an editor leave delivery running in the background without sending again', () => {
  render(
    <PublishProgressDialog
      {...props}
      publishJob={job}
      publishInFlight
      activePublishProcessedCount={1}
      activePublishProgressPercent={33}
      activePublishSentCount={1}
      activePublishPendingCount={2}
    />,
  );
  expect(screen.getByText('1 / 3')).toBeTruthy();
  expect(screen.getByText('Publishing and sending')).toBeTruthy();
  escape();
  expect(props.closePublishDialog).not.toHaveBeenCalled();
  click('Continue in background');
  expect(props.closePublishDialog).toHaveBeenCalledWith(true);
  expect(props.handlePublishConfirm).not.toHaveBeenCalled();
});

it.each([
  ['completed', 0, /delivery has finished/, false],
  ['completed_with_failures', 1, /delivery has finished/, true],
  ['no_recipients', 0, /No eligible newsletter recipients/, false],
  ['queue_failed', 0, /newsletter could not be queued/, true],
] as const)(
  'explains a %s outcome without offering another publish',
  (status, failed, description, showError) => {
    render(
      <PublishProgressDialog
        {...props}
        publishJob={job}
        activePublishStatus={status}
        activePublishFailedCount={failed}
        activePublishSentCount={3 - failed}
        activePublishLastError="Mail service unavailable"
      />,
    );
    expect(screen.getByText(description)).toBeTruthy();
    expect(Boolean(screen.queryByText('Mail service unavailable'))).toBe(showError);
    expect(screen.queryByText('Publish now')).toBeNull();
    click('Done');
    expect(props.closePublishDialog).toHaveBeenCalledWith(true);
  },
);
