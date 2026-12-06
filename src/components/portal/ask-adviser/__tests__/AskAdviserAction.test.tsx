import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AskAdviserAction } from '../AskAdviserAction';
import {
  ADVISER_NOTE_MAX,
  ADVISER_TEAM_LABEL,
  type AdviserRequestSummary,
} from '../../../../shared/vasco-adviser-request';

const request = (overrides: Partial<AdviserRequestSummary> = {}): AdviserRequestSummary => ({
  id: 'r-1',
  sessionId: 's-1',
  answerDigest: 'abc-1',
  createdAt: '2026-12-04T12:32:00.000Z',
  sentTo: 'Thabo',
  ...overrides,
});

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const openForm = () => click('Ask my adviser to look at this');
const noteField = () => screen.getByLabelText('A note for your adviser (optional)');
const typeNote = (value: string) => fireEvent.change(noteField(), { target: { value } });

describe('AskAdviserAction', () => {
  it('starts as one quiet button, with nothing sent until the client confirms', async () => {
    const onSend = vi.fn(async () => undefined);
    render(<AskAdviserAction sent={null} onSend={onSend} />);

    openForm();

    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByText('Send this to your adviser')).toBeTruthy();
    expect(
      screen.getByText('They will see your question and this answer, and come back to you.'),
    ).toBeTruthy();
  });

  it('sends the note the client typed', async () => {
    const onSend = vi.fn(async () => undefined);
    render(<AskAdviserAction sent={null} onSend={onSend} />);

    openForm();
    typeNote('Call me after 5.');
    click('Send to my adviser');

    await waitFor(() => expect(onSend).toHaveBeenCalledWith('Call me after 5.'));
  });

  it('sends without a note: the note is optional', async () => {
    const onSend = vi.fn(async () => undefined);
    render(<AskAdviserAction sent={null} onSend={onSend} />);

    openForm();
    click('Send to my adviser');

    await waitFor(() => expect(onSend).toHaveBeenCalledWith(''));
  });

  it('cannot be sent twice while the first is on its way', async () => {
    let finish: () => void = () => undefined;
    const onSend = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    render(<AskAdviserAction sent={null} onSend={onSend} />);

    openForm();
    click('Send to my adviser');

    const sending = await screen.findByRole('button', { name: 'Sending…' });
    expect((sending as HTMLButtonElement).disabled).toBe(true);
    expect((noteField() as HTMLTextAreaElement).disabled).toBe(true);
    fireEvent.click(sending);
    expect(onSend).toHaveBeenCalledTimes(1);

    finish();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Sending…' })).toBeNull());
  });

  it('shows the server’s own words when it refuses, and keeps the note', async () => {
    const onSend = vi.fn(async () => {
      throw new Error('You have sent your adviser 5 questions in the last day.');
    });
    render(<AskAdviserAction sent={null} onSend={onSend} />);

    openForm();
    typeNote('Please');
    click('Send to my adviser');

    expect((await screen.findByRole('alert')).textContent).toBe(
      'You have sent your adviser 5 questions in the last day.',
    );
    expect((noteField() as HTMLTextAreaElement).value).toBe('Please');
    expect(
      (screen.getByRole('button', { name: 'Send to my adviser' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('falls back to a plain sentence when the failure has no message', async () => {
    const onSend = vi.fn(async () => {
      throw 'boom';
    });
    render(<AskAdviserAction sent={null} onSend={onSend} />);

    openForm();
    click('Send to my adviser');

    expect((await screen.findByRole('alert')).textContent).toBe(
      'We could not send that to your adviser. Please try again.',
    );
  });

  it('cancels back to the button without sending', async () => {
    const onSend = vi.fn(async () => undefined);
    render(<AskAdviserAction sent={null} onSend={onSend} />);

    openForm();
    click('Cancel');

    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Ask my adviser to look at this' })).toBeTruthy();
  });

  it('holds the note to the length the server accepts', async () => {
    render(<AskAdviserAction sent={null} onSend={vi.fn(async () => undefined)} />);

    openForm();
    typeNote('x'.repeat(ADVISER_NOTE_MAX + 50));

    expect((noteField() as HTMLTextAreaElement).value).toHaveLength(ADVISER_NOTE_MAX);
  });

  it('says who it went to once sent, and offers no second send', () => {
    render(<AskAdviserAction sent={request()} onSend={vi.fn()} />);

    expect(screen.getByRole('status').textContent).toMatch(
      /^Sent to your adviser, Thabo on .+ at .+\. They will come back to you\.$/,
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('names the team when no adviser is assigned', () => {
    render(<AskAdviserAction sent={request({ sentTo: ADVISER_TEAM_LABEL })} onSend={vi.fn()} />);

    expect(screen.getByRole('status').textContent).toMatch(/^Sent to the Navigate Wealth team on /);
  });

  it('still confirms when the stored time cannot be read', () => {
    render(<AskAdviserAction sent={request({ createdAt: 'not a date' })} onSend={vi.fn()} />);

    expect(screen.getByRole('status').textContent).toBe(
      'Sent to your adviser, Thabo. They will come back to you.',
    );
  });
});
