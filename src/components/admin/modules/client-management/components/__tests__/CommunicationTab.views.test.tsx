import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, renderWithQueryClient, screen, waitFor } from '@/test/utils';
import { MemoryRouter, useLocation } from 'react-router';
import type { Client } from '../../types';
import { communicationApi } from '../../../communication';
import type { ComposeFormProps } from '../communication/ComposeForm';
import type { HistoryDialogProps } from '../communication/HistoryDialog';

const logs = vi.hoisted(() => ({ fail: false, subjects: ['Welcome to Navigate Wealth'] }));
const compose = vi.hoisted(() => ({ attachments: [] as File[] }));
vi.mock('../../../communication', () => ({
  communicationApi: {
    getClientLogs: vi.fn(async () => {
      if (logs.fail) throw new Error('400 Bad Request');
      return logs.subjects.map((subject, index) => ({
        id: String(index),
        subject,
        category: 'General',
        created_at: '2026-04-14T11:02:00Z',
        read: true,
        sent_via_email: true,
      }));
    }),
    sendDirectMessage: vi.fn(async ({ subject }: { subject: string }) => {
      logs.subjects.push(subject);
      return { status: 'completed' };
    }),
    uploadFile: vi.fn(async (file: File) => ({ id: `stored-${file.name}`, name: file.name })),
    deleteLog: vi.fn(async (id: string) => {
      logs.subjects.splice(Number(id), 1);
    }),
  },
}));
vi.mock('../communication/ComposeForm', () => ({
  ComposeForm: (props: ComposeFormProps) => (
    <div>
      compose form
      <button onClick={props.onViewHistory}>View history</button>
      <button
        onClick={() =>
          props.onSend({
            subject: 'Review booked',
            message: 'See you next week.',
            category: 'General',
            priority: 'normal',
            sendEmail: false,
            attachments: compose.attachments,
            encryptAttachments: false,
            ccAdmin: false,
            additionalCc: '',
          })
        }
      >
        Send
      </button>
    </div>
  ),
}));
vi.mock('../communication/HistoryDialog', () => ({
  HistoryDialog: (props: HistoryDialogProps) => (
    <div>
      history {props.inline ? 'inline' : 'dialog'} · {props.communications.length}
      {props.communications.map((log) => (
        <button key={log.id} onClick={() => props.onDelete(log.id)}>
          Delete {log.subject}
        </button>
      ))}
    </div>
  ),
}));

import { CommunicationTab } from '../CommunicationTab';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  logs.subjects = ['Welcome to Navigate Wealth'];
  compose.attachments = [];
});

function Location() {
  return <output data-testid="search">{useLocation().search}</output>;
}

const client = { id: 'c1', firstName: 'Elsa', lastName: 'van Wyk', email: 'e@x.co' } as Client;

function renderTab(url = '/') {
  return renderWithQueryClient(
    <MemoryRouter initialEntries={[url]}>
      <CommunicationTab client={client} />
      <Location />
    </MemoryRouter>,
  );
}

describe('Client communication tab', () => {
  it('opens on Compose with the recent messages beside it', async () => {
    renderTab();
    expect(screen.getByText(/compose form/)).toBeTruthy();
    expect(await screen.findByText('Welcome to Navigate Wealth')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'History · 1' })).toBeTruthy();
  });

  it('shows the history in the page, kept in the address', async () => {
    renderTab();
    fireEvent.click(screen.getByRole('button', { name: 'View history' }));
    await waitFor(() => expect(screen.getByTestId('search').textContent).toBe('?cview=history'));
    expect(await screen.findByText(/history inline/)).toBeTruthy();
  });

  it('reads history once after sending and shows the new message', async () => {
    renderTab();
    await screen.findByText('Welcome to Navigate Wealth');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByText('Review booked');
    expect(communicationApi.getClientLogs).toHaveBeenCalledTimes(2); // initial read + refresh
  });

  it('uploads files first and sends references, which the request size limit lets through', async () => {
    compose.attachments = [new File(['%PDF'], 'fees.pdf'), new File(['%PDF'], 'advice.pdf')];
    renderTab();
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByText('Review booked');
    expect(communicationApi.sendDirectMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        attachments: [
          { id: 'stored-fees.pdf', name: 'fees.pdf' },
          { id: 'stored-advice.pdf', name: 'advice.pdf' },
        ],
      }),
    );
  });

  it('reads history once after a confirmed deletion and drops the message', async () => {
    renderTab('/?cview=history');
    fireEvent.click(
      await screen.findByRole('button', { name: 'Delete Welcome to Navigate Wealth' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Delete Communication' }));
    await screen.findByRole('tab', { name: 'History · 0' });
    expect(communicationApi.getClientLogs).toHaveBeenCalledTimes(2);
  });

  it('shows an error in History, not an empty history, when messages fail to load', async () => {
    logs.fail = true;
    try {
      renderTab('/?cview=history');
      expect(
        await screen.findByText("Couldn't load the communication history", {}, { timeout: 5000 }),
      ).toBeTruthy();
    } finally {
      logs.fail = false;
    }
  });
});
