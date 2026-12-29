import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, renderInRouter, screen } from '@/test/utils';

vi.mock('react-quill-new', async () => {
  const { forwardRef } = await import('react');
  return { default: forwardRef(() => <div />) };
});

import { ComposeForm } from '../ComposeForm';

afterEach(cleanup);

/** Chooses a file the way a browser does: emptying the picker empties its list too. */
function choose(input: HTMLInputElement, name: string) {
  const list = [new File(['%PDF'], name, { type: 'application/pdf' })];
  Object.defineProperty(input, 'files', { configurable: true, get: () => list });
  Object.defineProperty(input, 'value', {
    configurable: true,
    get: () => (list.length ? `C:\\fakepath\\${name}` : ''),
    set: () => void (list.length = 0),
  });
  fireEvent.change(input);
}

it('keeps every file chosen for a client message, also after typing', () => {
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
  const picker = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  fireEvent.change(screen.getByLabelText('Subject *'), { target: { value: 'Your review' } });
  choose(picker, 'policy.pdf');
  choose(picker, 'statement.pdf');
  expect(
    screen.getAllByRole('button', { name: /^Remove / }).map((b) => b.getAttribute('aria-label')),
  ).toEqual(['Remove policy.pdf', 'Remove statement.pdf']);
  expect(picker.value).toBe('');
});
