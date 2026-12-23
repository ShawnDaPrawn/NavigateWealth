import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SchedulingConfig } from '../../../types';

const { createCampaign, sendCampaign } = vi.hoisted(() => ({
  createCampaign: vi.fn(),
  sendCampaign: vi.fn(),
}));
vi.mock('../../../api', () => ({ communicationApi: { createCampaign, sendCampaign } }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { Step3Review } from '../Step3Review';

beforeEach(() => createCampaign.mockReset().mockResolvedValue({ id: 'campaign-1' }));
afterEach(cleanup);

function renderStep(scheduling: SchedulingConfig) {
  render(
    <Step3Review
      draft={{
        step: 3,
        channel: 'email',
        recipientType: 'single',
        selectedRecipients: [],
        subject: 'Year end',
        bodyHtml: '<p>Hi</p>',
        attachments: [],
        scheduling,
      }}
      updateDraft={vi.fn()}
      onBack={vi.fn()}
      onReset={vi.fn()}
    />,
  );
}

// The time and the repeat settings used to be left out of the request.
it('sends the server the time and the repeat settings', async () => {
  renderStep({
    type: 'scheduled',
    startDate: new Date(2099, 0, 31),
    time: '08:00',
    isRecurring: true,
    endCondition: 'after_occurrences',
    endOccurrences: 3,
  });
  expect(screen.getByRole('status').textContent).toBe(
    'Sends on 31 January 2099 at 08:00. Repeats monthly, 3 times in total.',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Schedule repeating send' }));
  expect(await screen.findByText(/will be sent on 31 January 2099 at 08:00/)).toBeDefined();
  expect(createCampaign.mock.calls[0][0].scheduling).toEqual({
    type: 'scheduled',
    startDate: '2099-01-31T06:00:00.000Z',
    isRecurring: true,
    recurringFrequency: 'monthly',
    endCondition: 'after_occurrences',
    endOccurrences: 3,
  });
  expect(sendCampaign).not.toHaveBeenCalled();
});

it('needs a time before it can be scheduled', () => {
  renderStep({ type: 'scheduled', startDate: new Date(2099, 0, 31) });
  expect(screen.getByRole('status').textContent).toBe('Choose a date and time to send.');
  expect(screen.getByRole('button', { name: /Schedule for/ })).toHaveProperty('disabled', true);
});
it.each([
  ['partial', 1, 1, 'Some messages failed'],
  ['rejected', 0, 2, 'Campaign delivery failed'],
] as const)('reports %s without a success banner', async (status, sent, failed, title) => {
  sendCampaign.mockResolvedValueOnce({ success: sent > 0, status, sent, failed });
  renderStep({ type: 'immediate' });
  fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
  expect(await screen.findByText(title)).toBeDefined();
  expect(screen.getByRole('status').textContent).toContain(sent + ' sent · ' + failed + ' failed');
});
