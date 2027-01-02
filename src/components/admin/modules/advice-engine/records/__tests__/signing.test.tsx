import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { fireEvent, renderWithQueryClient, screen, waitFor, within } from '@/test/utils';
import { DataRouter } from '@/test/DataRouter';
import { sampleContent, sampleRecord } from '@/shared/advice-records/__tests__/sampleRecord';
import type { SignaturePlace, Signing } from '@/shared/advice-records/signing';
import {
  adviceRecordsApi,
  AdviceRecordsApiError,
  type ShownRecord,
} from '@/utils/advice-records/adviceRecordsApi';
import { RecordPage } from '../RecordPage';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../RecordPreview', () => ({ RecordPreview: () => <div>Document</div> }));
const esign = vi.hoisted(() => ({
  uploadDocument: vi.fn(),
  sendInvites: vi.fn(),
  downloadDocument: vi.fn(),
}));
vi.mock('../../../esign', () => ({ esignApi: esign }));
const may = vi.hoisted(() => ({ esign: true }));
vi.mock('../../../personnel/shell', () => ({
  useCurrentUserPermissions: () => ({ can: (module: string) => module !== 'esign' || may.esign }),
}));

const ENVELOPE = '11111111-1111-4111-8111-111111111111';
const box = { page: 9, x: 10, y: 50, width: 50, height: 10 };
const places: SignaturePlace[] = [
  { ...box, role: 'client', kind: 'signature' },
  { ...box, role: 'second-client', kind: 'signature' },
  { ...box, role: 'adviser', kind: 'signature' },
];
const content = sampleContent();
content.people.forEach((person, at) => {
  person.identity = [{ label: 'Email', value: ['cedar@example.com', ''][at] }];
});
content.adviser.email = 'avery@example.com';
const signing = (over: Partial<Signing> = {}): Signing => ({
  ...{ envelopeId: ENVELOPE, state: 'waiting', decision: '' },
  people: [
    { name: 'Cedar Example', state: 'signed', at: '2026-06-02T08:00:00.000Z' },
    { name: 'Avery Adviser', state: 'waiting', at: null },
  ],
  ...over,
});
const shown = (state: Signing | null = null): ShownRecord => ({
  record: sampleRecord({ content, status: 'final' }),
  ...{ filed: true, files: [], versions: [], places, signing: state },
});
const api = {
  get: vi.spyOn(adviceRecordsApi, 'get'),
  pdf: vi.spyOn(adviceRecordsApi, 'pdf'),
  sentIn: vi.spyOn(adviceRecordsApi, 'sentIn'),
};
const open = () =>
  renderWithQueryClient(
    <DataRouter>
      <RecordPage id="r1" writeNow={false} onOpen={vi.fn()} onClose={vi.fn()} />
    </DataRouter>,
  );
const press = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));
const send = async () =>
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Send' }));

beforeEach(() => {
  for (const spy of [...Object.values(api), ...Object.values(esign)]) spy.mockReset();
  vi.mocked(toast.error).mockClear();
  vi.mocked(toast.success).mockClear();
  api.pdf.mockResolvedValue(new Blob(['%PDF']));
  api.sentIn.mockResolvedValue(shown(signing({ state: null, people: [] })));
  esign.uploadDocument.mockResolvedValue({ envelope: { id: ENVELOPE } });
  esign.sendInvites.mockResolvedValue({ refused: [] });
});

describe('sending a finished record for signature', () => {
  it('sends the issued PDF with its boxes to everybody, and then shows who has signed', async () => {
    api.get.mockResolvedValueOnce(shown()).mockResolvedValue(shown(signing()));
    open();
    await press('Send for signature');
    // One client has no address on file: nothing goes out until there is one.
    await send();
    expect(await screen.findByText('Add an email address to send it to.')).toBeTruthy();
    expect(esign.uploadDocument).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/^Maple Example/), {
      target: { value: ' maple@example.com ' },
    });
    await send();
    expect(await screen.findByText('Out for signature')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();

    const [{ files, context }] = esign.uploadDocument.mock.calls[0];
    expect(files[0].type).toBe('application/pdf');
    expect(context).toMatchObject({ clientId: content.people[0].clientId });
    expect(api.sentIn).toHaveBeenCalledWith(sampleRecord().id, ENVELOPE);
    const [envelope, invites] = esign.sendInvites.mock.calls[0];
    expect(envelope).toBe(ENVELOPE);
    expect(invites.signers.map(({ email }: { email: string }) => email)).toEqual([
      ...['cedar@example.com', 'maple@example.com', 'avery@example.com'],
    ]);
    expect(invites.fields).toHaveLength(3);
    expect(screen.getByText(/^Signed 0?2 .*2026/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Send for signature' })).toBeNull();
  });

  it('sends the same document on the next try when the emails fail', async () => {
    content.people[1].identity[0].value = 'maple@example.com';
    api.get.mockResolvedValue(shown());
    esign.sendInvites.mockRejectedValueOnce(new Error('The mail server is down'));
    open();
    await press('Send for signature');
    await send();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('The mail server is down'));
    await send();
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(esign.uploadDocument).toHaveBeenCalledTimes(1);
    expect(esign.sendInvites).toHaveBeenCalledTimes(2);
  });

  it('sends the document of another window that prepared it first', async () => {
    api.get.mockResolvedValue(shown());
    api.sentIn.mockResolvedValue(
      shown(signing({ state: null, people: [], envelopeId: 'prepared-before' })),
    );
    open();
    await press('Send for signature');
    await send();
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(esign.sendInvites.mock.calls[0][0]).toBe('prepared-before');
  });

  it('shows how far it is when somebody else has sent it meanwhile', async () => {
    api.get.mockResolvedValueOnce(shown()).mockResolvedValue(shown(signing()));
    api.sentIn.mockRejectedValue(new AdviceRecordsApiError('Out already', 409, 'RECORD_SENT'));
    open();
    await press('Send for signature');
    await send();
    expect(await screen.findByText('Out for signature')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(esign.sendInvites).not.toHaveBeenCalled();
  });

  it('says whose email could not be sent', async () => {
    api.get.mockResolvedValue(shown());
    esign.sendInvites.mockResolvedValue({ refused: ['Cedar Example'] });
    open();
    await press('Send for signature');
    await send();
    await waitFor(() =>
      expect(vi.mocked(toast.error).mock.calls[0]?.[0]).toContain('Cedar Example'),
    );
  });
});

describe('a record that was sent', () => {
  it.each([true, false])('links to E-Signature for who has that module: %s', async (given) => {
    may.esign = given;
    api.get.mockResolvedValue(shown(signing()));
    open();
    await screen.findByText('Signatures');
    expect(screen.queryAllByRole('link', { name: 'Open in E-Signature' })).toHaveLength(+given);
    may.esign = true;
  });

  it('offers the signed copy and says what the client chose', async () => {
    const decision = 'I do not want to go ahead now.';
    api.get.mockResolvedValue(shown(signing({ state: 'signed', decision })));
    open();
    await press('Download signed copy');
    await waitFor(() => expect(esign.downloadDocument).toHaveBeenCalled());
    expect(esign.downloadDocument.mock.calls[0][0]).toBe(ENVELOPE);
    expect(screen.getByText(`“${decision}”`)).toBeTruthy();
  });

  it('can be sent again when it was declined or ran out', async () => {
    api.get.mockResolvedValue(shown(signing({ state: 'stopped' })));
    open();
    await press('Send again');
    await send();
    await waitFor(() => expect(esign.uploadDocument).toHaveBeenCalled());
  });
});
