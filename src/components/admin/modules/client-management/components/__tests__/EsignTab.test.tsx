/** Exercise the client drawer through the real e-sign queries, wizard and request serializers. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { EsignTab } from '../EsignTab';
import type { Client } from '../../types';

const http = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
}));
vi.mock('@/utils/api/client', () => ({ api: http }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('../DocumentSummaryTimeline', () => ({ DocumentSummaryTimeline: () => null }));

// The PDF editor needs a browser canvas. Expose only its actions back to the drawer.
vi.mock('../../../esign', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../esign')>();
  return {
    ...actual,
    PrepareFormStudio: (props: ComponentProps<typeof actual.PrepareFormStudio>) => (
      <>
        <a href={props.documentUrl}>{props.envelope.title}</a>
        <button
          onClick={() => {
            props.onSignersChange?.([{ name: 'Lee', email: 'lee@example.com', otpRequired: true }]);
            props.onEnvelopeUpdated?.({
              ...props.envelope,
              title: 'Revised',
              message: 'Read carefully',
            });
          }}
        >
          Revise draft
        </button>
        <button onClick={props.onBack}>Back to recipients</button>
        <button onClick={() => props.onSaveFields?.(props.envelope.fields ?? [])}>
          Save fields
        </button>
        <button onClick={() => props.onSendForSignature?.()}>Send invites</button>
      </>
    ),
  };
});

const client: Client = {
  id: 'c1',
  firstName: 'Alex',
  lastName: 'Lee',
  email: 'alex+work@example.com',
  preferredName: 'Alex',
  createdAt: '2026-01-01T00:00:00Z',
  applicationStatus: 'approved',
  deleted: false,
  suspended: false,
};
const list = '/esign/clients/c1/envelopes?email=alex%2Bwork%40example.com';
const draft = {
  id: 'd1',
  title: 'Mandate',
  status: 'draft',
  client_id: client.id,
  created_at: client.createdAt,
};
const path = '/esign/envelopes/d1';
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

function openTab() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<EsignTab selectedClient={client} />, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  http.get.mockResolvedValue({ envelopes: [draft] });
});

describe('client e-signature history', () => {
  it('queries only the current client and drops the previous history on a client change', async () => {
    const { rerender } = openTab();
    await screen.findByText('Mandate');
    expect(http.get).toHaveBeenCalledExactlyOnceWith(list);
    http.get.mockResolvedValue({
      envelopes: [{ ...draft, id: 'd2', client_id: 'c2', title: 'Consent' }],
    });
    rerender(<EsignTab selectedClient={{ ...client, id: 'c2', email: 'sam@example.com' }} />);
    await screen.findByText('Consent');
    expect(http.get).toHaveBeenLastCalledWith(
      '/esign/clients/c2/envelopes?email=sam%40example.com',
    );
    expect(screen.queryByText('Mandate')).toBeNull();
  });

  it('combines lifecycle groups with a case-insensitive title search and clears both', async () => {
    const rows = ['sent', 'viewed', 'partially_signed', 'declined', 'rejected', 'completed'].map(
      (status) => ({ ...draft, status, id: status, title: `Policy ${status}` }),
    );
    http.get.mockResolvedValue({ envelopes: [draft, ...rows] });
    openTab();
    await screen.findByText('Mandate');
    click(/Pending\s*3/);
    expect(screen.getAllByText(/^Policy /).map((row) => row.textContent)).toEqual([
      'Policy sent',
      'Policy viewed',
      'Policy partially_signed',
    ]);
    fireEvent.change(screen.getByLabelText('Search envelopes'), { target: { value: '  VIEWED ' } });
    expect(screen.getAllByText(/^Policy /)).toHaveLength(1);
    click(/Rejected\s*2/);
    expect(screen.getByText('No envelopes match your filters')).toBeTruthy();
    click('Clear filters');
    expect(screen.getAllByText(/^Policy /)).toHaveLength(6);
    expect(screen.getByText('Mandate')).toBeTruthy();
  });

  it('keeps an expired draft out of the studio and lets the user retry', async () => {
    http.get
      .mockResolvedValueOnce({ envelopes: [draft] })
      .mockResolvedValueOnce(draft)
      .mockResolvedValueOnce({ url: null })
      .mockResolvedValueOnce(draft)
      .mockResolvedValueOnce({ url: '/fresh.pdf' });
    openTab();
    fireEvent.click(await screen.findByText('Mandate'));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('expired')),
    );
    expect(screen.queryByText('Send invites')).toBeNull();
    click('Continue');
    expect((await screen.findByRole('link', { name: 'Mandate' })).getAttribute('href')).toBe(
      '/fresh.pdf',
    );
    expect(http.get).toHaveBeenLastCalledWith(`${path}/document`);
  });

  it('retains the draft after failed saves and sends, then sends the correct recipient assignments', async () => {
    const signers = [
      { recipientKey: 'r1', name: 'Copy', email: 'copy@example.com', kind: 'cc' },
      {
        recipientKey: 'r2',
        name: 'Alex Lee',
        email: client.email,
        clientId: client.id,
        otpRequired: true,
      },
    ];
    const field = { id: 'signature', signer_id: 'r2', type: 'signature' };
    http.get
      .mockResolvedValueOnce({ envelopes: [draft] })
      .mockResolvedValueOnce({
        ...draft,
        draft_signers: signers,
        fields: [field],
        message: 'Please review',
        expires_at: new Date(Date.now() + 7 * 86400000).toISOString(),
      })
      .mockResolvedValueOnce({ url: '/draft.pdf' })
      .mockResolvedValue({ envelopes: [{ ...draft, status: 'sent' }] });
    http.put.mockRejectedValueOnce(new Error('Save failed'));
    http.post.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce({ success: true });
    openTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));
    await screen.findByText('Save fields');
    vi.mocked(toast.success).mockClear();
    click('Save fields');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/fields/i)));
    expect(http.put).toHaveBeenCalledWith(`${path}/fields`, { fields: [field] });
    click('Send invites');
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('not sent')),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(http.get).toHaveBeenCalledTimes(3);
    click('Send invites');
    await screen.findByRole('button', { name: 'View details' });
    expect(http.post).toHaveBeenLastCalledWith(
      `${path}/invites`,
      expect.objectContaining({
        message: 'Please review',
        expiryDays: 7,
        signers: [
          expect.objectContaining({ kind: 'cc' }),
          expect.objectContaining({
            email: client.email,
            clientId: client.id,
            otpRequired: true,
          }),
        ],
        fields: [{ ...field, signerIndex: 1 }],
      }),
    );
    expect(http.get).toHaveBeenLastCalledWith(list);
    expect(toast.success).toHaveBeenCalledWith('Document sent for signature!');
  });

  it('preselects the client, preserves edits after upload failure and reuses the draft on Back', async () => {
    http.post
      .mockRejectedValueOnce(new Error('File rejected'))
      .mockResolvedValueOnce({ envelope: draft });
    openTab();
    fireEvent.click(await screen.findByRole('button', { name: 'New envelope' }));
    const add = screen.getByRole('button', { name: /Next: Add Recipients/ });
    expect(add.hasAttribute('disabled')).toBe(true);
    const file = new File(['%PDF'], 'Mandate.pdf', { type: 'application/pdf' });
    fireEvent.change(await screen.findByLabelText(/Drop PDFs here/), { target: { files: [file] } });
    fireEvent.click(add);
    await screen.findByText(client.email);
    click(/Next: Prepare Fields/);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('File rejected'));
    expect(http.put).not.toHaveBeenCalled();
    click(/Next: Prepare Fields/);
    await screen.findByText('Back to recipients');
    const [url, form] = http.post.mock.lastCall!;
    expect(url).toBe('/esign/envelopes/upload');
    expect(JSON.parse(form.get('context'))).toMatchObject({
      clientId: client.id,
      title: 'Mandate',
    });
    expect(form.get('files').name).toBe(file.name);
    expect(http.put).toHaveBeenCalledWith(`${path}/draft-signers`, {
      signers: [
        expect.objectContaining({ email: client.email, clientId: client.id, otpRequired: true }),
      ],
    });
    click('Back to recipients');
    click(/Next: Prepare Fields/);
    await screen.findByText('Back to recipients');
    expect(http.patch).toHaveBeenCalledWith(
      `${path}/draft-settings`,
      expect.objectContaining({ title: 'Mandate' }),
    );
    expect(http.post).toHaveBeenCalledTimes(2);
  });
});

describe('a document that starts in this client’s file', () => {
  const start = async () => {
    http.post.mockResolvedValue({ envelope: draft });
    openTab();
    fireEvent.click(await screen.findByRole('button', { name: 'New envelope' }));
    const file = new File(['%PDF'], 'Mandate.pdf', { type: 'application/pdf' });
    fireEvent.change(await screen.findByLabelText(/Drop PDFs here/), { target: { files: [file] } });
    click(/Next: Add Recipients/);
    await screen.findByText(client.email);
  };

  it('can be saved as a draft while nobody is on it', async () => {
    await start();
    click(/Remove/);
    await waitFor(() => expect(screen.queryByText(client.email)).toBeNull());
    click('Exit');
    click('Save as draft');
    await screen.findByText('New envelope');
    expect(http.put).toHaveBeenCalledWith(`${path}/draft-signers`, { signers: [] });
    const [, form] = http.post.mock.lastCall!;
    expect(JSON.parse(form.get('context'))).toMatchObject({ clientId: client.id });
  });

  it('says whose invitation could not be sent', async () => {
    await start();
    click(/Next: Prepare Fields/);
    await screen.findByText('Send invites');
    http.post.mockResolvedValue({ envelopeId: 'd1', refused: ['Alex Lee'] });
    vi.mocked(toast.success).mockClear();
    click('Send invites');
    await screen.findByText('New envelope');
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining('no email could be sent to Alex Lee'),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe('client envelope recovery and actions', () => {
  it('exits an untouched upload without creating a draft', async () => {
    http.get.mockResolvedValue({ envelopes: [] });
    openTab();
    fireEvent.click((await screen.findAllByRole('button', { name: 'New envelope' }))[0]);
    click('Exit');
    expect(screen.getByText('No envelopes yet')).toBeTruthy();
    expect(http.get).toHaveBeenCalledTimes(1);
    expect(http.post).not.toHaveBeenCalled();
  });

  it('keeps an uploaded draft open on a signer save error and retries without duplicating it', async () => {
    http.post.mockResolvedValue({ envelope: { ...draft, documentUrl: '/original.pdf' } });
    http.put.mockRejectedValueOnce(new Error('Recipients unavailable'));
    openTab();
    fireEvent.click(await screen.findByRole('button', { name: 'New envelope' }));
    const file = new File(['%PDF'], 'Advice.pdf', { type: 'application/pdf' });
    fireEvent.change(await screen.findByLabelText(/Drop PDFs here/), { target: { files: [file] } });
    click(/Next: Add Recipients/);
    await screen.findByText(client.email);
    click('Exit');
    click('Save as draft');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Recipients unavailable'));
    expect(toast.success).not.toHaveBeenCalled();
    click('Save as draft');
    await screen.findByText('New envelope');
    expect(http.post).toHaveBeenCalledTimes(1);
    expect(http.put).toHaveBeenCalledTimes(2);
    expect(http.patch).toHaveBeenCalledWith(
      path + '/draft-settings',
      expect.objectContaining({ title: 'Advice' }),
    );
    expect(http.get).toHaveBeenLastCalledWith(list);
  });

  it('uses the embedded PDF on a URL lookup failure and sends the revised recipients and settings', async () => {
    http.get
      .mockResolvedValueOnce({ envelopes: [draft] })
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ ...draft, documentUrl: '/original.pdf' })
      .mockRejectedValueOnce(new Error('Unavailable'));
    http.post.mockResolvedValue({ envelopeId: 'd1' });
    openTab();
    fireEvent.click(await screen.findByText('Mandate'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Envelope not found'));
    click('Continue');
    expect((await screen.findByRole('link')).getAttribute('href')).toBe('/original.pdf');
    click('Revise draft');
    expect(screen.getByRole('link', { name: 'Revised' })).toBeTruthy();
    click('Save fields');
    await waitFor(() => expect(http.put).toHaveBeenCalledWith(path + '/fields', { fields: [] }));
    click('Send invites');
    await screen.findByText('New envelope');
    expect(http.post).toHaveBeenCalledWith(
      path + '/invites',
      expect.objectContaining({
        message: 'Read carefully',
        signers: [expect.objectContaining({ email: 'lee@example.com' })],
      }),
    );
  });

  it.each(['Delete', 'Recall'])('refreshes only after a confirmed %s succeeds', async (action) => {
    const deleting = action === 'Delete';
    const mutate = deleting ? http.delete : http.post;
    mutate.mockRejectedValueOnce(new Error('Conflict')).mockResolvedValueOnce({ success: true });
    http.get
      .mockResolvedValueOnce({ envelopes: [{ ...draft, status: deleting ? 'draft' : 'sent' }] })
      .mockResolvedValue({ envelopes: [] });
    openTab();
    await screen.findByText('Mandate');
    async function confirm() {
      fireEvent.pointerDown(screen.getByRole('button', { name: /More actions/ }), {
        button: 0,
        ctrlKey: false,
      });
      fireEvent.click(await screen.findByRole('menuitem', { name: new RegExp(action) }));
      if (!deleting)
        fireEvent.change(screen.getByLabelText('Reason for recall'), {
          target: { value: 'Replaced' },
        });
      click(action);
    }
    await confirm();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/was not/)));
    expect(http.get).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Mandate')).toBeTruthy();
    await confirm();
    await waitFor(() => expect(screen.queryByText('Mandate')).toBeNull());
    if (deleting) expect(http.delete).toHaveBeenCalledWith(path);
    else expect(http.post).toHaveBeenCalledWith(path + '/recall', { reason: 'Replaced' });
    expect(http.get).toHaveBeenCalledTimes(2);
  });

  it('reports actual reminder delivery counts from the selected envelope', async () => {
    http.get
      .mockResolvedValueOnce({ envelopes: [{ ...draft, status: 'sent', signers: [] }] })
      .mockResolvedValue({ config: null });
    http.post
      .mockResolvedValueOnce({ totalReminders: 2 })
      .mockResolvedValueOnce({ totalReminders: 1 })
      .mockResolvedValueOnce({ totalReminders: 0 });
    openTab();
    fireEvent.click(await screen.findByRole('button', { name: 'View details' }));
    for (const label of ['2 signers', '1 signer']) {
      click('Send Reminder');
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Reminder sent to ' + label));
    }
    click('Send Reminder');
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith('No pending signers to remind'));
    expect(http.post).toHaveBeenLastCalledWith(path + '/remind', {});
  });
});
