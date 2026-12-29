import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { createCampaign, sendCampaign } = vi.hoisted(() => ({
  createCampaign: vi.fn(),
  sendCampaign: vi.fn(),
}));
vi.mock('../../../api', () => ({ communicationApi: { createCampaign, sendCampaign } }));

import { APIError } from '../../../../../../../utils/api/client';
import { Step3Review } from '../Step3Review';

const updateDraft = vi.fn();
const onSent = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  createCampaign.mockResolvedValue({ id: 'message-1' });
});
afterEach(cleanup);

function send() {
  render(
    <Step3Review
      draft={{
        id: 'message-1',
        step: 3,
        channel: 'email',
        recipientType: 'single',
        selectedRecipients: [],
        subject: 'Year end, {{first_name}}',
        bodyHtml: '<p>Hi</p>',
        attachments: [],
        scheduling: { type: 'immediate' },
      }}
      updateDraft={updateDraft}
      onBack={vi.fn()}
      onReset={vi.fn()}
      onSent={onSent}
    />,
  );
  expect(screen.getByText('Year end, John')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
}

// Every send used to end on "Success!", also when nobody was emailed.
it.each([
  [{ status: 'completed', sent: 1, total: 1 }, 'Message sent', 'It was sent to 1 recipient.'],
  [
    { status: 'partial', sent: 1, total: 3, failureReason: 'No email address on file' },
    'Some recipients did not get it',
    'It was sent to 1 of 3 recipients. Reason: No email address on file',
  ],
  [
    { status: 'failed', sent: 0, total: 3, failureReason: 'network timeout' },
    'Message not sent',
    'No email went out to your 3 recipients. Reason: network timeout',
  ],
  [{ status: 'sending', sent: 0, total: null }, 'Still sending', /on its way/],
  [
    { status: 'failed', sent: 0, total: null, failureReason: 'Some may have it.' },
    'The send did not finish',
    'Some may have it.',
  ],
])('says what happened: %j', async (result, title, text) => {
  sendCampaign.mockResolvedValue(result);
  send();
  expect(await screen.findByRole('heading', { name: title })).toBeDefined();
  expect(screen.getByText(text)).toBeDefined();
});

it('keeps a message nobody got, to send again as a new one', async () => {
  sendCampaign.mockResolvedValue({ status: 'failed', sent: 0, total: 1 });
  send();
  fireEvent.click(await screen.findByRole('button', { name: 'Back to the message' }));
  expect(screen.getByRole('button', { name: 'Send now' })).toBeDefined();
  expect(updateDraft).toHaveBeenCalledWith({ id: expect.not.stringMatching('message-1') });
});

it('presses the same message again after a lost reply', async () => {
  sendCampaign.mockRejectedValueOnce(new Error('Load failed'));
  send();
  // On the page, not in a toast: a toast covered the button it points to.
  expect((await screen.findByRole('alert')).textContent).toContain('nobody is emailed twice');
  expect(onSent).not.toHaveBeenCalled();
  sendCampaign.mockResolvedValue({ status: 'completed', sent: 1, total: 1 });
  fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
  await screen.findByText('Message sent');
  expect(onSent).toHaveBeenCalledTimes(1);
  expect(createCampaign.mock.calls.map(([payload]) => payload.id)).toEqual([
    'message-1',
    'message-1',
  ]);
});

it('says what to do when the message is too large, and keeps it', async () => {
  createCampaign.mockRejectedValueOnce(new APIError('Request body too large', 413));
  send();
  expect((await screen.findByRole('alert')).textContent).toContain(
    'This message is too large to send, so nothing went out.',
  );
  expect(sendCampaign).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Send now' })).toBeDefined();
});
