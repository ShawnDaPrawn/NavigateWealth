/**
 * CommunicationDetailDialog — an automated email (from the email delivery log)
 * shows the stored preview as its content, and says why when there is none,
 * instead of an empty box.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { CommunicationDetailDialog } from '../CommunicationDetailDialog';
import type { CommunicationLog } from '../../../../communication';

const AUTOMATED: CommunicationLog = {
  id: 'delivery:1',
  subject: 'New article: A correction, a rebound, and the question underneath both',
  category: 'New article notification',
  created_at: '2026-11-24T10:01:00Z',
  read: true,
  sender_name: 'Navigate Wealth (automated)',
  sent_via_email: true,
  email_status: 'sent',
  automated: true,
  email_kind: 'publication_notification',
};

function open(comm: CommunicationLog) {
  render(<CommunicationDetailDialog communication={comm} onClose={vi.fn()} onDelete={vi.fn()} />);
}

afterEach(cleanup);

describe('CommunicationDetailDialog — automated email content', () => {
  it('shows the stored preview as plain text, not HTML', () => {
    open({
      ...AUTOMATED,
      preview: 'Hi Shawn, markets fell <b>sharply</b> then recovered. Read more [link]',
      preview_truncated: false,
    });
    const body = screen.getByTestId('automated-email-preview');
    expect(body.textContent).toBe(
      'Hi Shawn, markets fell <b>sharply</b> then recovered. Read more [link]',
    );
    expect(body.querySelector('b')).toBeNull();
    expect(screen.getByText(/The text of the email as sent/)).toBeTruthy();
  });

  it('marks a shortened preview', () => {
    open({ ...AUTOMATED, preview: 'Opening paragraph', preview_truncated: true });
    expect(screen.getByTestId('automated-email-preview').textContent).toBe('Opening paragraph…');
    expect(screen.getByText(/The full email is not kept/)).toBeTruthy();
  });

  it('says a sensitive email is not kept', () => {
    open({ ...AUTOMATED, email_kind: 'esign_code', preview: null, preview_withheld: true });
    expect(screen.getByTestId('automated-email-no-content').textContent).toMatch(
      /one-time code or a secure link/,
    );
  });

  it('says an older email was sent before its text was recorded', () => {
    open({ ...AUTOMATED, preview: null, preview_withheld: false });
    expect(screen.getByTestId('automated-email-no-content').textContent).toMatch(/not recorded/);
  });
});
