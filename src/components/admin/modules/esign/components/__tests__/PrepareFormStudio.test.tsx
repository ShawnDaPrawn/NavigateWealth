/**
 * PrepareFormStudio — Render / Characterization Test (Phase 4)
 * ============================================================
 *
 * Locks the mount + document-load contract AND the editor chrome (field
 * palette, recipient legend, toolbar actions) of PrepareFormStudio — a Phase 6
 * decomposition target (the "42-state-variable blob" being pulled into composed
 * hooks) — so a regression during extraction fails CI.
 *
 * Notes:
 *   • PDFViewer is stubbed — it drives pdfjs/canvas rendering jsdom does not
 *     implement. It renders unconditionally, so the stub doubles as the
 *     "studio mounted" anchor.
 *   • esignApi is mocked; the studio calls listEnvelopeDocuments(envelope.id)
 *     on mount (failure there is non-fatal by design).
 *   • Imports RTL helpers from the shared `@/test/utils` module.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, act } from '@/test/utils';
import type { EsignEnvelope, SignerFormData } from '@/components/admin/modules/esign/types';

// Loaded with the window "Manage pages"; it needs a real browser.
vi.mock('pdfjs-dist', () => ({ GlobalWorkerOptions: {}, getDocument: vi.fn() }));
vi.mock('@/components/admin/modules/esign/components/PDFViewer', () => ({
  PDFViewer: ({ onFieldPlace }: { onFieldPlace: (field: { type: 'signature' }) => void }) => (
    <button data-testid="pdf-viewer-stub" onClick={() => onFieldPlace({ type: 'signature' })}>
      Place field
    </button>
  ),
}));

const listEnvelopeDocuments = vi.fn(async (..._args: unknown[]) => ({
  documents: [] as unknown[],
}));
vi.mock('@/components/admin/modules/esign/api', () => ({
  esignApi: {
    listEnvelopeDocuments: (...args: unknown[]) => listEnvelopeDocuments(...args),
    addEnvelopeDocument: vi.fn(),
    removeEnvelopeDocument: vi.fn(),
    updateDraftSettings: vi.fn(),
    saveDraftSigners: vi.fn(),
  },
}));

import { PrepareFormStudio } from '@/components/admin/modules/esign/components/PrepareFormStudio';

const envelope = {
  id: 'env-1',
  status: 'draft',
  title: 'Test Envelope',
  fields: [],
} as unknown as EsignEnvelope;

const signers = [
  { email: 'signer@test.co', name: 'Signer One', role: 'signer' },
] as unknown as SignerFormData[];

beforeEach(() => {
  vi.clearAllMocks();
});

describe('PrepareFormStudio', () => {
  it('mounts the studio (PDF surface) and loads envelope documents on mount', async () => {
    render(<PrepareFormStudio envelope={envelope} signers={signers} />);

    // The studio always renders the PDF surface — its presence proves the
    // 1,800-line component mounted without throwing.
    expect(screen.getByTestId('pdf-viewer-stub')).toBeTruthy();

    await waitFor(() => {
      expect(listEnvelopeDocuments).toHaveBeenCalledWith('env-1');
    });
  });

  it('renders without throwing when there are no signers', () => {
    render(<PrepareFormStudio envelope={envelope} signers={[]} />);
    expect(screen.getByTestId('pdf-viewer-stub')).toBeTruthy();
  });

  it('renders the field palette with the placeable field types', () => {
    render(<PrepareFormStudio envelope={envelope} signers={signers} />);

    expect(screen.getAllByText('Signature').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Date').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Checkbox').length).toBeGreaterThan(0);
  });

  it('lists the envelope signers in the recipient legend', () => {
    render(<PrepareFormStudio envelope={envelope} signers={signers} />);
    expect(screen.getAllByText('Signer One').length).toBeGreaterThan(0);
  });

  it('labels the send action from the sendActionLabel prop', () => {
    render(
      <PrepareFormStudio
        envelope={envelope}
        signers={signers}
        sendActionLabel="Send for Signature"
      />,
    );
    expect(screen.getByText('Send for Signature')).toBeTruthy();
  });

  it('starts with undo and redo disabled (empty history)', () => {
    render(<PrepareFormStudio envelope={envelope} signers={signers} />);

    expect((screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Redo' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('PrepareFormStudio interactions', () => {
  it.each([
    ['Send', 'changed@example.test', 0, 0],
    ['Send', signers[0].email, 1, 0],
    ['Back', signers[0].email, 0, 1],
  ] as const)(
    'locks the studio during %s and checks the recipient after saving (%s)',
    async (action, email, sends, exits) => {
      let finish!: (ok: boolean) => void;
      const save = new Promise<boolean>((resolve) => {
        finish = resolve;
      });
      const recipient = { ...signers[0], recipientKey: 'same-slot' };
      const props = {
        envelope,
        onBack: vi.fn(),
        onSendForSignature: vi.fn(),
        onSaveFields: () => save,
      };
      const { rerender } = render(<PrepareFormStudio {...props} signers={[recipient]} />);
      fireEvent.click(screen.getByText('Place field'));
      fireEvent.click(screen.getByRole('button', { name: action }));
      const disabled = (button: HTMLElement) => (button as HTMLButtonElement).disabled;
      const locked = [
        disabled(screen.getByText('Back')),
        disabled(screen.getByTitle('Edit recipients')),
        disabled(screen.getByRole('button', { name: action === 'Back' ? 'Send' : 'Sending' })),
      ];
      // The parent may rebuild an equivalent array, or change an address without
      // changing the recipient key or the assigned fields.
      rerender(<PrepareFormStudio {...props} signers={[{ ...recipient, email }]} />);
      await act(async () => {
        finish(true);
      });
      expect(props.onSendForSignature).toHaveBeenCalledTimes(sends);
      expect(props.onBack).toHaveBeenCalledTimes(exits);
      expect(locked).toEqual([true, true, true]);
      expect(disabled(screen.getByTitle('Edit recipients'))).toBe(false);
    },
  );

  it('keeps unsaved edits on failed Send and Back, and respects an explicit discard', async () => {
    const onSaveFields = vi.fn().mockResolvedValue(false);
    const onBack = vi.fn();
    const onSendForSignature = vi.fn();
    const { unmount } = render(
      <PrepareFormStudio
        envelope={envelope}
        signers={signers}
        onSaveFields={onSaveFields}
        onBack={onBack}
        onSendForSignature={onSendForSignature}
      />,
    );
    fireEvent.click(screen.getByText('Place field'));
    const back = screen.getByRole('button', { name: 'Back' }) as HTMLButtonElement;
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(back.disabled).toBe(false));
    expect(onSaveFields).toHaveBeenCalledTimes(1);
    fireEvent.click(back);
    fireEvent.click(await screen.findByText('Stay'));
    await waitFor(() => expect(back.disabled).toBe(false));
    expect(onBack).not.toHaveBeenCalled();
    expect(onSendForSignature).not.toHaveBeenCalled();
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    fireEvent.click(back);
    fireEvent.click(await screen.findByText('Discard and leave'));
    await waitFor(() => expect(onBack).toHaveBeenCalledTimes(1));
    unmount();
    expect(onSaveFields).toHaveBeenCalledTimes(3);
  });

  it('opens the first document for a placed field that names none', async () => {
    const documents = ['one', 'two'].map((id, i) => ({
      document_id: id,
      display_name: `Contract ${id}`,
      original_filename: `${id}.pdf`,
      position: i,
    }));
    listEnvelopeDocuments.mockResolvedValueOnce({ documents });
    const field = { type: 'signature', signer_id: signers[0].email, page: 1, required: true };
    const fields = [
      // Placed when an envelope still had one document.
      { ...field, id: 'f1', metadata: { label: 'Sign the old one' } },
      { ...field, id: 'f2', metadata: { label: 'Sign the second' }, document_id: 'two' },
    ] as unknown as EsignEnvelope['fields'];
    render(
      <PrepareFormStudio
        envelope={{ ...envelope, document_id: 'one', fields }}
        signers={signers}
      />,
    );
    const open = () =>
      screen
        .getAllByRole('button', { name: /^Contract/ })
        .find((tab) => tab.getAttribute('aria-current') === 'true')?.textContent;
    fireEvent.click(await screen.findByRole('button', { name: /^Contract two/ }));
    expect(open()).toContain('Contract two');
    fireEvent.click(screen.getByRole('button', { name: /^Placed Fields/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Sign the old one.*Page 1/ }));
    expect(open()).toContain('Contract one');
    fireEvent.click(screen.getByRole('button', { name: /^Sign the second.*Page 1/ }));
    expect(open()).toContain('Contract two');
  });

  it('Save button is disabled on initial mount (no unsaved changes)', () => {
    render(<PrepareFormStudio envelope={envelope} signers={signers} />);
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('calls onSendForSignature when the Send button is clicked with pre-loaded fields', async () => {
    const onSendForSignature = vi.fn(async () => {});
    const envelopeWithField = {
      ...envelope,
      fields: [
        {
          id: 'field-1',
          envelope_id: 'env-1',
          type: 'signature',
          // Placed before recipients had keys: pointed at by email. Still
          // resolves to the recipient.
          signer_id: 'signer@test.co',
          page: 1,
          x: 100,
          y: 200,
          width: 100,
          height: 50,
          required: true,
          metadata: {},
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-01T00:00:00.000Z',
        },
      ],
    } as unknown as EsignEnvelope;

    render(
      <PrepareFormStudio
        envelope={envelopeWithField}
        signers={signers}
        sendActionLabel="Send for Signature"
        onSendForSignature={onSendForSignature}
      />,
    );

    screen.getByRole('button', { name: /send for signature/i }).click();

    await waitFor(() => {
      expect(onSendForSignature).toHaveBeenCalled();
    });
  });

  it('refuses to send a field that is assigned to nobody', async () => {
    // The send path used to hand such a field to recipient 1 without a word.
    const onSendForSignature = vi.fn(async () => {});
    const envelopeWithOrphan = {
      ...envelope,
      fields: [
        {
          id: 'field-1',
          envelope_id: 'env-1',
          type: 'signature',
          signer_id: 'removed@test.co',
          page: 1,
          x: 10,
          y: 10,
          width: 100,
          height: 50,
          required: true,
          metadata: {},
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-01T00:00:00.000Z',
        },
      ],
    } as unknown as EsignEnvelope;

    render(
      <PrepareFormStudio
        envelope={envelopeWithOrphan}
        signers={signers}
        sendActionLabel="Send for Signature"
        onSendForSignature={onSendForSignature}
      />,
    );

    screen.getByRole('button', { name: /send for signature/i }).click();
    await new Promise((r) => setTimeout(r, 50));
    expect(onSendForSignature).not.toHaveBeenCalled();
  });
});
