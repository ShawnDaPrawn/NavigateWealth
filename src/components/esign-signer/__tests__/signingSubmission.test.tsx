/**
 * What the signing page sends for the signer, and what it says when sending
 * fails, on both signing screens. The server prints every value it is sent on
 * the signed document, so a value the signer cannot see must not be in it.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@/test/utils';
import type { SignatureData, SignerSessionData } from '../types';

const service = vi.hoisted(() => ({
  saveSignerSignature: vi.fn(async () => ({ success: true })),
  pauseSigning: vi.fn(async () => ({ success: true })),
}));
const uploadAttachment = vi.hoisted(() => vi.fn());
vi.mock('../services/esignSignerService', () => ({
  esignSignerService: service,
  uploadAttachmentForSigner: uploadAttachment,
}));

vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: '' }));
vi.mock('pdfjs-dist', () => {
  const page = {
    getViewport: () => ({ width: 595, height: 842, scale: 1 }),
    render: () => ({ promise: Promise.resolve(), cancel() {} }),
    cleanup() {},
  };
  const pdf = { numPages: 1, getPage: async () => page, destroy() {}, cleanup() {} };
  return {
    GlobalWorkerOptions: { workerSrc: '' },
    version: '4.0.0',
    getDocument: () => ({ promise: Promise.resolve(pdf), destroy() {} }),
  };
});

import { SigningWorkflow } from '../SigningWorkflow';
import { ESignWorkspace } from '../../../site/sections/ESignWorkspace';

beforeAll(() => {
  const ctx2d = new Proxy(
    {},
    { get: (_t, key) => (key === 'measureText' ? () => ({ width: 0 }) : () => undefined) },
  );
  HTMLCanvasElement.prototype.getContext = vi.fn(
    () => ctx2d,
  ) as unknown as HTMLCanvasElement['getContext'];
  Element.prototype.scrollIntoView = vi.fn();
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof IntersectionObserver;
});

const SAVED = 'data:image/png;base64,U0FWRUQ=';
const onlyWhenTicked = (sourceFieldId: string) => ({
  conditional: { rules: [{ sourceFieldId, operator: 'is_checked' }] },
});
let row = 0;
const field = (id: string, type: string, extra: object = {}) => ({
  id,
  type,
  page: 1,
  x: 10,
  y: (row += 5),
  width: 150,
  height: 20,
  required: false,
  signer_id: 'signer-1',
  ...extra,
});
const signature = (id: string, extra: object = {}) =>
  field(id, 'signature', { required: true, height: 40, ...extra });

const onComplete = vi.fn();
const onReject = vi.fn(async (): Promise<string | undefined> => undefined);
const onCheckLapsed = vi.fn(async () => {});
const submit = vi.fn(async (_token: string, _signatures: SignatureData[]) => ({
  success: true,
  error: undefined as string | undefined,
}));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  row = 0;
  vi.spyOn(window, 'close').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** What was sent, by field. */
const sent = () =>
  Object.fromEntries(submit.mock.calls.at(-1)![1].map((s) => [s.field_id, s.value]));
const fieldNamed = (name: string) => screen.findByRole('button', { name });
const input = (label = /^Text field/) => screen.findByRole('textbox', { name: label });

describe.each([
  ['Navigator', ESignWorkspace],
  ['live', SigningWorkflow],
] as const)('the %s signing page', (_design, Workspace) => {
  function open(fields: object[], over: Partial<SignerSessionData> = {}) {
    return render(
      <Workspace
        lang="en"
        token="tok-1"
        sessionData={
          {
            envelope_id: 'env-1',
            envelope_title: 'Record of Advice',
            signer_id: 'signer-1',
            signer_name: 'Ann Example',
            signer_email: 'ann@example.com',
            signer_status: 'otp_verified',
            otp_required: false,
            document_url: 'https://example.com/doc.pdf',
            page_count: 1,
            saved_signature: SAVED,
            fields,
            ...over,
          } as SignerSessionData
        }
        onComplete={onComplete}
        onReject={onReject}
        submitSignature={submit}
        onCheckLapsed={onCheckLapsed}
      />,
    );
  }
  async function press(name: RegExp) {
    const button = await waitFor(() => {
      const found = screen.getByRole('button', { name }) as HTMLButtonElement;
      expect(found.disabled).toBe(false);
      return found;
    });
    fireEvent.click(button);
  }
  /** Start opens the first required field, here the signature, and adopts the saved one. */
  async function startAndSign() {
    await press(/^start$/i);
    await press(/^adopt signature$/i);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  }
  async function finish() {
    await press(/^finish$/i);
    const dialog = await screen.findByRole('dialog');
    const consent = within(dialog).getByRole('checkbox') as HTMLInputElement;
    if (!consent.checked && consent.getAttribute('aria-checked') !== 'true')
      fireEvent.click(consent);
    fireEvent.click(within(dialog).getByRole('button', { name: /submit signature/i }));
  }
  async function type(value: string) {
    const box = await input();
    fireEvent.change(box, { target: { value } });
    fireEvent.blur(box);
  }

  it('sends what was signed, ticked, typed and chosen, once, and then completes', async () => {
    open([
      signature('sig'),
      field('agree', 'checkbox'),
      field('note', 'text'),
      field('plan', 'dropdown', { metadata: { options: ['Plan A', 'Plan B'] } }),
    ]);
    await startAndSign();
    fireEvent.click(await fieldNamed('Checkbox field'));
    fireEvent.click(await fieldNamed('Text field'));
    await type('  Seen with my broker ');
    fireEvent.click(await fieldNamed('Dropdown field'));
    fireEvent.click(await screen.findByRole('button', { name: 'Plan B' }));
    await press(/^confirm/i);
    await finish();
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
    expect(submit).toHaveBeenCalledTimes(1);
    expect(sent()).toEqual({
      sig: SAVED,
      agree: 'true',
      note: 'Seen with my broker',
      plan: 'Plan B',
    });
    expect(service.saveSignerSignature).toHaveBeenCalledWith('tok-1', { signature: SAVED });
    // Nothing of the signed document is left behind on the device.
    expect(localStorage.length).toBe(0);
  });

  it('leaves out a detail that went back into hiding, and a signature never shown', async () => {
    open([
      signature('sig'),
      field('married', 'checkbox'),
      field('spouse', 'text', { metadata: onlyWhenTicked('married') }),
      signature('spouse-sig', { metadata: onlyWhenTicked('married') }),
      signature('waiver-sig', { metadata: onlyWhenTicked('never') }),
      field('never', 'checkbox'),
    ]);
    await startAndSign();
    fireEvent.click((await screen.findAllByRole('button', { name: 'Checkbox field' }))[0]!);
    fireEvent.click(await fieldNamed('Text field'));
    await type('Bob Example');
    // The signer unticks the box again: the spouse's fields leave the page.
    fireEvent.click(await fieldNamed('Checkbox field, completed'));
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Text field/ })).toBeNull());
    await finish();
    await waitFor(() => expect(submit).toHaveBeenCalled());
    expect(sent()).toEqual({ sig: SAVED });
  });

  it.each([
    [true, 'Text field'],
    [false, 'Text field, completed: Bob Example'],
  ])('with "Clear when hidden" %s, a field that comes back is a %s', async (clearOnHide, now) => {
    const { conditional } = onlyWhenTicked('married');
    open([
      signature('sig'),
      field('married', 'checkbox'),
      field('spouse', 'text', { metadata: { conditional: { ...conditional, clearOnHide } } }),
    ]);
    await startAndSign();
    fireEvent.click(await fieldNamed('Checkbox field'));
    fireEvent.click(await fieldNamed('Text field'));
    await type('Bob Example');
    fireEvent.click(await fieldNamed('Checkbox field, completed'));
    fireEvent.click(await fieldNamed('Checkbox field'));
    expect(await fieldNamed(now)).toBeTruthy();
  });

  it.each([
    [false, /^finish$/i],
    [true, /^next field$/i],
  ])(
    'clears the name a signer corrected, and never brings the old one back',
    async (required, cta) => {
      const { conditional } = onlyWhenTicked('married');
      open([
        signature('sig'),
        field('married', 'checkbox'),
        field('spouse', 'text', {
          value: 'Former Name',
          required,
          metadata: { conditional: { ...conditional, clearOnHide: true } },
        }),
      ]);
      await startAndSign();
      const tick = async (now: string) => fireEvent.click(await fieldNamed(now));
      // The sender's detail is there the first time the field is shown.
      await tick('Checkbox field');
      expect(await screen.findByText('Former Name')).toBeTruthy();
      fireEvent.click(await screen.findByRole('button', { name: /^Text field.*completed/ }));
      await type('Bob Example');
      await tick('Checkbox field, completed');
      await tick('Checkbox field');
      expect(
        await screen.findByRole('button', { name: /^Text field(?!.*completed)/ }),
      ).toBeTruthy();
      expect(screen.queryByText('Former Name')).toBeNull();
      expect(screen.getByRole('button', { name: cta })).toBeTruthy();
      if (required) return;
      await finish();
      await waitFor(() => expect(submit).toHaveBeenCalled());
      expect(sent()).toEqual({ sig: SAVED, married: 'true', spouse: '' });
    },
  );

  it('sends a calculated amount as it is shown', async () => {
    open([
      signature('sig'),
      field('premium', 'text', { value: '1200' }),
      field('yearly', 'text', {
        metadata: { calculated: { formula: '{field:premium} * 12', precision: 2, prefix: 'R' } },
      }),
    ]);
    await startAndSign();
    await finish();
    await waitFor(() => expect(submit).toHaveBeenCalled());
    expect(sent()).toMatchObject({ sig: SAVED, yearly: 'R14400.00' });
  });

  it('says why sending failed, keeps everything, and sends the same again', async () => {
    submit.mockResolvedValueOnce({ success: false, error: 'This document has expired.' });
    open([signature('sig'), field('note', 'text')]);
    await startAndSign();
    fireEvent.click(await fieldNamed('Text field'));
    await type('Keep me');
    await finish();
    expect(await screen.findByText('This document has expired.')).toBeTruthy();
    expect(onComplete).not.toHaveBeenCalled();

    await finish();
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
    expect(submit.mock.calls[1]).toEqual(submit.mock.calls[0]);
    expect(sent()).toEqual({ sig: SAVED, note: 'Keep me' });
  });

  it('says so when sending breaks off, and lets the signer press Finish again', async () => {
    submit.mockRejectedValueOnce(new Error('socket closed'));
    open([signature('sig')]);
    await startAndSign();
    await finish();
    expect(await screen.findByText('An unexpected error occurred. Please try again.')).toBeTruthy();
    await finish();
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
  });

  it('brings back what was filled in when the link is opened again', async () => {
    const fields = [signature('sig'), field('note', 'text')];
    const { unmount } = open(fields);
    await startAndSign();
    fireEvent.click(await fieldNamed('Text field'));
    await type('Half done');
    unmount();

    open(fields);
    await finish();
    await waitFor(() => expect(submit).toHaveBeenCalled());
    expect(sent()).toEqual({ sig: SAVED, note: 'Half done' });
  });

  it('records the progress when the signer leaves for later, and lets them go if that fails', async () => {
    service.pauseSigning.mockRejectedValueOnce(new Error('offline'));
    open([signature('sig'), field('id', 'text', { required: true })]);
    await startAndSign();
    fireEvent.click(await screen.findByRole('button', { name: /finish later/i }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(
      within(dialog).getByRole('button', { name: /save (and|&) (close|exit|leave)/i }),
    );
    await waitFor(() => expect(window.close).toHaveBeenCalled());
    expect(service.pauseSigning).toHaveBeenCalledWith('tok-1', { completed: 1, required: 2 });
    expect(submit).not.toHaveBeenCalled();
  });

  it.each([
    ['the website', '(display-mode: browser)', '/'],
    ['Log in, in the installed app', '(display-mode: standalone)', '/login'],
  ])('goes to %s when the signer leaves and the tab stays open', async (_, mode, home) => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === mode }));
    open([signature('sig')]);
    await startAndSign();
    const address = { ...window.location, href: '' };
    vi.stubGlobal('location', address);
    fireEvent.click(await screen.findByRole('button', { name: /finish later/i }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: /save (and|&) (close|exit|leave)/i,
      }),
    );
    await waitFor(() => expect(address.href).toBe(home));
  });

  it('leaves nothing on the device once the document is declined, and everything if that failed', async () => {
    onReject.mockResolvedValueOnce('Network error. Please check your connection.');
    open([signature('sig')]);
    await startAndSign();
    const decline = async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Decline to sign' }));
      const dialog = await screen.findByRole('dialog');
      fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Wrong amount' } });
      fireEvent.click(within(dialog).getByRole('button', { name: /decline document/i }));
    };
    await decline();
    expect(await screen.findByText('Network error. Please check your connection.')).toBeTruthy();
    expect(localStorage.length).toBe(1);
    await decline();
    await waitFor(() => expect(localStorage.length).toBe(0));
    expect(onReject).toHaveBeenLastCalledWith('Wrong amount');
  });

  describe('a file the signer attaches', () => {
    const fields = () => [signature('sig'), field('proof', 'attachment')];
    async function attach(file = new File(['x'], 'proof.pdf', { type: 'application/pdf' })) {
      fireEvent.click(await fieldNamed('Attachment field'));
      const picker = document.querySelector('input[type="file"]') as HTMLInputElement;
      fireEvent.change(picker, { target: { files: [file] } });
    }

    it('is on the document before it can be sent', async () => {
      let arrived = (_: object) => {};
      uploadAttachment.mockReturnValueOnce(new Promise((resolve) => (arrived = resolve)));
      open(fields());
      await startAndSign();
      await attach();
      // Sending now would leave the file behind: the link stops working.
      const waiting = await screen.findByRole('button', { name: /^uploading$/i });
      expect((waiting as HTMLButtonElement).disabled).toBe(true);

      await act(async () => arrived({ attachmentId: 'att-1', filename: 'proof.pdf', size: 1 }));
      await finish();
      await waitFor(() => expect(submit).toHaveBeenCalled());
      expect(sent()).toEqual({ sig: SAVED, proof: 'attachment:att-1' });
    });

    it('is refused over 25MB, and a failed upload says why', async () => {
      uploadAttachment.mockRejectedValueOnce(new Error('File type not allowed'));
      open(fields());
      await startAndSign();
      const huge = new File(['x'], 'huge.pdf', { type: 'application/pdf' });
      Object.defineProperty(huge, 'size', { value: 26 * 1024 * 1024 });
      await attach(huge);
      expect(await screen.findByText('Attachment exceeds the 25MB limit.')).toBeTruthy();
      expect(uploadAttachment).not.toHaveBeenCalled();
      await attach();
      expect(await screen.findByText('File type not allowed')).toBeTruthy();
      // The page asks for a new code when the refusal says that the last one lapsed.
      expect(onCheckLapsed).toHaveBeenCalledWith('File type not allowed');
      await finish();
      await waitFor(() => expect(submit).toHaveBeenCalled());
      expect(sent()).toEqual({ sig: SAVED });
    });
  });
});

describe('a date chosen on a phone', () => {
  // A signer abroad: the date in South Africa's calendar, not the device's.
  it.each(['America/New_York', 'Africa/Johannesburg', 'Pacific/Auckland'])(
    'is the date that was picked, in %s',
    async (zone) => {
      vi.stubEnv('TZ', zone);
      vi.stubGlobal('matchMedia', () => ({
        matches: true,
        addEventListener() {},
        removeEventListener() {},
      }));
      render(
        <ESignWorkspace
          lang="en"
          token="tok-1"
          sessionData={
            {
              envelope_id: 'env-1',
              envelope_title: 'Record of Advice',
              signer_id: 'signer-1',
              signer_name: 'Ann Example',
              signer_email: 'ann@example.com',
              document_url: 'https://example.com/doc.pdf',
              page_count: 1,
              fields: [field('born', 'date', { required: true })],
            } as unknown as SignerSessionData
          }
          onComplete={onComplete}
          onReject={onReject}
          submitSignature={submit}
        />,
      );
      const start = await waitFor(() => {
        const button = screen.getByRole('button', { name: /^start$/i }) as HTMLButtonElement;
        expect(button.disabled).toBe(false);
        return button;
      });
      fireEvent.click(start);
      fireEvent.change(await screen.findByLabelText('Select date', { selector: 'input' }), {
        target: { value: '2026-12-27' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
      fireEvent.click(await screen.findByRole('button', { name: /^finish$/i }));
      const dialog = await screen.findByRole('dialog');
      fireEvent.click(within(dialog).getByRole('checkbox'));
      fireEvent.click(within(dialog).getByRole('button', { name: /submit signature/i }));
      await waitFor(() => expect(submit).toHaveBeenCalled());
      expect(sent()).toEqual({ born: '27 Dec 2026' });
    },
  );
});
