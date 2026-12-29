import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, renderInRouter, screen } from '@/test/utils';

vi.mock('react-quill-new', async () => {
  const { forwardRef } = await import('react');
  const Editor = ({ value, onChange }: { value: string; onChange: (html: string) => void }) => (
    <textarea aria-label="Message" value={value} onChange={(e) => onChange(e.target.value)} />
  );
  return { default: forwardRef((props: Parameters<typeof Editor>[0], _ref) => Editor(props)) };
});

import { ComposeForm } from '../ComposeForm';

afterEach(cleanup);

/** A file that says it is this big, without allocating it. */
function fileOf(name: string, megabytes: number): File {
  const file = new File(['%PDF'], name, { type: 'application/pdf' });
  Object.defineProperty(file, 'size', { value: megabytes * 1024 * 1024 });
  return file;
}

describe('attachments on a message to one client', () => {
  it('says when they are too large to email, before Send, and what to do', () => {
    const { container } = renderInRouter(
      <ComposeForm
        clientFirstName="Elsa"
        clientLastName="Example"
        clientId="c1"
        clientEmail="elsa@example.com"
        onSend={vi.fn()}
        isSending={false}
        onViewHistory={vi.fn()}
      />,
    );
    const attach = (...files: File[]) =>
      fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files } });
    const send = () => screen.getByRole('button', { name: 'Send Communication' });
    fireEvent.change(screen.getByLabelText('Subject *'), { target: { value: 'Your review' } });
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: '<p>Hello</p>' } });

    attach(fileOf('policy.pdf', 6));
    expect(send()).toHaveProperty('disabled', false);

    attach(fileOf('statement.pdf', 5));
    expect(screen.getByRole('alert').textContent).toBe(
      'Attachments can be 10 MB in total. Remove one or use a smaller file.',
    );
    expect(send()).toHaveProperty('disabled', true);

    fireEvent.click(screen.getByRole('button', { name: 'Remove statement.pdf' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(send()).toHaveProperty('disabled', false);
  });
});
