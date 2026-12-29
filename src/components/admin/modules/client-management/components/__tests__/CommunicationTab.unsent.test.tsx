/**
 * A message half written in a client's file: looking into the history beside it, or
 * opening another tab, used to throw it away without a word.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  asksBeforeClosing,
  cleanup,
  fireEvent,
  renderWithQueryClient,
  screen,
  waitFor,
} from '@/test/utils';
import { DataRouter } from '@/test/DataRouter';
import type { Client } from '../../types';
import { communicationApi } from '../../../communication';
import { CommunicationTab } from '../CommunicationTab';

vi.mock('../../../communication', () => ({
  communicationApi: {
    getClientLogs: vi.fn(async () => []),
    sendDirectMessage: vi.fn(async () => ({ status: 'completed' })),
  },
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock('../../../../components/FormattedTextBox', () => ({
  FormattedTextBox: (props: { value: string; onChange: (value: string) => void }) => (
    <textarea
      aria-label="Message"
      value={props.value}
      onChange={(e) => props.onChange(e.target.value)}
    />
  ),
}));

const client = { id: 'c1', firstName: 'Elsa', lastName: 'van Wyk', email: 'e@x.co' } as Client;

beforeEach(() => {
  renderWithQueryClient(<CommunicationTab client={client} />, { wrapper: DataRouter });
});
afterEach(cleanup);

const subject = () => screen.getByLabelText<HTMLInputElement>('Subject *');

it('is still there after a look into the history', async () => {
  fireEvent.change(subject(), { target: { value: 'About your review' } });
  fireEvent.click(screen.getByRole('button', { name: 'View history' }));
  await waitFor(() =>
    expect(screen.getByRole('tab', { name: /^History/ }).getAttribute('aria-selected')).toBe(
      'true',
    ),
  );
  expect(screen.queryByRole('alertdialog')).toBeNull();
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Compose' }), { button: 0 });
  await waitFor(() => expect(subject().value).toBe('About your review'));
});

it('is asked about before it is left, and no longer once it is sent', async () => {
  expect(asksBeforeClosing()).toBe(false);
  fireEvent.change(subject(), { target: { value: 'About your review' } });
  expect(asksBeforeClosing()).toBe(true);
  fireEvent.change(subject(), { target: { value: '' } });
  expect(asksBeforeClosing()).toBe(false);

  fireEvent.change(subject(), { target: { value: 'About your review' } });
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: '<p>See you.</p>' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send Communication' }));
  await waitFor(() => expect(subject().value).toBe(''));
  expect(communicationApi.sendDirectMessage).toHaveBeenCalledTimes(1);
  expect(asksBeforeClosing()).toBe(false);
});
