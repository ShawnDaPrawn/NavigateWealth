import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const { createCampaign, sendCampaign } = vi.hoisted(() => ({
  createCampaign: vi.fn().mockResolvedValue({ id: 'campaign-1' }),
  sendCampaign: vi.fn().mockResolvedValue({ status: 'completed', sent: 1, total: 1 }),
}));
vi.mock('../../../api', () => ({ communicationApi: { createCampaign, sendCampaign } }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { Step3Review } from '../Step3Review';

afterEach(cleanup);

// The draft holds the editor's own HTML, so the send is where it is cleaned.
it('sanitises the message it sends', async () => {
  render(
    <Step3Review
      draft={{
        step: 3,
        channel: 'email',
        recipientType: 'single',
        selectedRecipients: [],
        subject: 'Year end',
        bodyHtml: '<p>It&#39;s here</p><img src="x" onerror="alert(1)"><script>alert(1)</script>',
        attachments: [],
        scheduling: { type: 'immediate' },
      }}
      updateDraft={vi.fn()}
      onBack={vi.fn()}
      onReset={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
  await waitFor(() => expect(sendCampaign).toHaveBeenCalledWith('campaign-1'));
  expect(createCampaign.mock.calls[0][0].bodyHtml).toBe('<p>It\'s here</p><img src="x">');
});

// Attached files used to be listed on screen and left out of the request.
it('sends the attached files', async () => {
  const file = {
    id: 'a1',
    name: 'Fees.pdf',
    path: '1_Fees.pdf',
    bucket: 'make-91ed8379-communication',
    type: 'application/pdf',
    size: 5,
  };
  createCampaign.mockClear();
  render(
    <Step3Review
      draft={{
        step: 3,
        channel: 'email',
        recipientType: 'single',
        selectedRecipients: [],
        subject: 'Fees',
        bodyHtml: '<p>See attached</p>',
        attachments: [file],
        scheduling: { type: 'immediate' },
      }}
      updateDraft={vi.fn()}
      onBack={vi.fn()}
      onReset={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
  await waitFor(() => expect(createCampaign).toHaveBeenCalled());
  expect(createCampaign.mock.calls[0][0].attachments).toEqual([file]);
});
