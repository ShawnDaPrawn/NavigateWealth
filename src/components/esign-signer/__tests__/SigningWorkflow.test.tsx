/**
 * SigningWorkflow — render / characterization test (Phase 4 coverage push).
 *
 * The legally-significant signer experience (1,969-line god-file; a Phase 5/6
 * decomposition target). This locks the two-phase flow — READING (inert fields,
 * a single "Start" CTA) crossing into SIGNING (Start opens the first required
 * field and the CTA becomes "Next field") — plus the no-session guard, so a
 * regression in the signing flow fails CI.
 *
 * pdf.js (canvas PDF rendering), SignatureCanvas, and the signer service are
 * stubbed; jsdom canvas/observer/scroll gaps the workflow relies on are shimmed.
 */
import { cloneElement } from 'react';
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@/test/utils';
import type { SignerSessionData } from '../types';

beforeAll(() => {
  const ctx2d = {
    clearRect() {},
    fillRect() {},
    scale() {},
    drawImage() {},
    save() {},
    restore() {},
    translate() {},
    fillText() {},
    setTransform() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
    fill() {},
    rect() {},
    closePath() {},
    measureText: () => ({ width: 0 }),
    getImageData: () => ({ data: [] }),
    putImageData() {},
    createImageData: () => ({ data: [] }),
  };
  HTMLCanvasElement.prototype.getContext = vi.fn(
    () => ctx2d,
  ) as unknown as HTMLCanvasElement['getContext'];
  Element.prototype.scrollIntoView = vi.fn();
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
    root = null;
    rootMargin = '';
    thresholds = [];
  } as unknown as typeof IntersectionObserver;
  if (!window.matchMedia) {
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
    }) as unknown as typeof window.matchMedia;
  }
});

// Never started (pdf.js itself is stubbed); stubbing its URL import also keeps
// the file loadable where node_modules is a symlink.
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: '' }));
vi.mock('pdfjs-dist', () => {
  const page = {
    getViewport: () => ({ width: 595, height: 842, scale: 1 }),
    render: () => ({ promise: Promise.resolve(), cancel() {} }),
    cleanup() {},
  };
  const pdf = { numPages: 1, getPage: vi.fn(async () => page), destroy() {}, cleanup() {} };
  return {
    GlobalWorkerOptions: { workerSrc: '' },
    version: '4.0.0',
    // The document arrives a moment after the first render, as it does from
    // the network, so a test that clicks the still-disabled CTA fails every
    // run rather than only on a slow machine.
    getDocument: vi.fn(() => ({
      promise: new Promise((resolve) => setTimeout(() => resolve(pdf), 25)),
      destroy: vi.fn(),
    })),
  };
});

vi.mock('../SignatureCanvas', () => ({
  SignatureCanvas: () => <div data-testid="signature-canvas-stub" />,
}));
vi.mock('../FieldHighlight', () => ({
  FieldHighlight: () => <div data-testid="field-highlight-stub" />,
}));
vi.mock('../services/esignSignerService', () => ({
  esignSignerService: {
    saveSignerSignature: vi.fn(async () => ({ success: true })),
    pauseSigning: vi.fn(async () => ({ success: true })),
    downloadDocument: vi.fn(async () => null),
  },
  uploadAttachmentForSigner: vi.fn(),
}));

import { getDocument } from 'pdfjs-dist';
import { SigningWorkflow } from '../SigningWorkflow';
import { ESignWorkspace } from '../../../site/sections/ESignWorkspace';

function makeSession(over: Partial<SignerSessionData> = {}): SignerSessionData {
  return {
    envelope_id: 'env-1',
    envelope_title: 'Test Agreement',
    signer_id: 'signer-1',
    signer_name: 'Ann Example',
    signer_email: 'ann@example.co',
    signer_status: 'otp_verified',
    otp_required: false,
    document_url: 'https://example.co/doc.pdf',
    page_count: 1,
    fields: [
      {
        id: 'f1',
        type: 'signature',
        page: 1,
        x: 100,
        y: 100,
        width: 150,
        height: 40,
        required: true,
        signer_id: 'signer-1',
      },
      {
        id: 'f2',
        type: 'text',
        page: 1,
        x: 100,
        y: 200,
        width: 150,
        height: 30,
        required: false,
        signer_id: 'signer-1',
      },
    ],
    ...over,
  } as SignerSessionData;
}

function renderWorkflow(over: Partial<SignerSessionData> = {}) {
  const onComplete = vi.fn();
  const onReject = vi.fn();
  const submitSignature = vi.fn(async () => ({ success: true }));
  render(
    <SigningWorkflow
      token="tok-1"
      sessionData={makeSession(over)}
      onComplete={onComplete}
      onReject={onReject}
      submitSignature={submitSignature}
    />,
  );
  return { onComplete, onReject, submitSignature };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

/**
 * "Start" is drawn disabled until the document has loaded, and React drops a
 * click on a disabled button. Clicking it as soon as it appears loses the
 * click whenever the load is slower than the render, as on a busy CI runner,
 * and the next wait times out. Wait for it to be enabled.
 */
const START = /^start$/i;
/** The main button once signing has begun. Start opens the first required
 * field (here a signature, in a modal dialog), so the button may sit behind
 * the dialog: `hidden` finds it there. */
const findNext = () => screen.findByRole('button', { name: /^next field$/i, hidden: true });

async function clickStart() {
  const ready = await waitFor(() => {
    const button = screen.getByRole('button', { name: START }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    return button;
  });
  fireEvent.click(ready);
}

describe('SigningWorkflow', () => {
  it('renders the reading phase with signer identity and the Start CTA', async () => {
    renderWorkflow();
    expect(await screen.findByText(/ann@example\.co/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: START })).toBeTruthy();
    expect(screen.getByRole('button', { name: /decline/i })).toBeTruthy();
  });

  it('crosses into the signing phase and opens the first required field', async () => {
    renderWorkflow();
    await clickStart();
    expect(await findNext()).toBeTruthy();
    // The only required field is the signature: Start opened its dialog.
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('renders a guard state (without throwing) when there is no session', () => {
    render(
      <SigningWorkflow
        token="tok"
        sessionData={null}
        onComplete={vi.fn()}
        onReject={vi.fn()}
        submitSignature={vi.fn(async () => ({ success: true }))}
      />,
    );
    expect(document.body.textContent).toBeTruthy();
  });
});

describe.each([SigningWorkflow, ESignWorkspace])('signer session lifecycle', (Workspace) => {
  const view = (sessionData: SignerSessionData | null, token = 'first') => (
    <Workspace
      lang="en"
      token={token}
      sessionData={sessionData}
      onComplete={vi.fn()}
      onReject={vi.fn()}
      submitSignature={vi.fn()}
    />
  );

  it('retries a failed PDF request without submitting or replacing the session', async () => {
    vi.mocked(getDocument).mockImplementationOnce(() => {
      throw new Error('Network unavailable');
    });
    render(view(makeSession()));
    const retry = await screen.findByRole('button', { name: /try again/i });
    expect((screen.getByRole('button', { name: START }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(retry);
    await waitFor(() => expect(getDocument).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(document.querySelector('[data-page-number="1"] canvas')).toBeTruthy(),
    );
    expect((screen.getByRole('button', { name: START }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('can acquire, lose and reacquire a session without changing hook order', async () => {
    const { rerender } = render(view(null));
    expect(screen.getByText('Session Error')).toBeTruthy();
    rerender(view(makeSession()));
    await clickStart();
    expect(await findNext()).toBeTruthy();
    rerender(view(null));
    expect(vi.mocked(getDocument).mock.results[0].value.destroy).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Session Error')).toBeTruthy();
    rerender(view(makeSession(), 'second'));
    expect(await screen.findByRole('button', { name: START })).toBeTruthy();
  });

  it('says so when the document could not be declined', async () => {
    const refuse = async () => 'Document has expired';
    render(cloneElement(view(makeSession()), { onReject: refuse }));
    fireEvent.click(await screen.findByRole('button', { name: /^decline( to sign)?$/i }));
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'Wrong amount' } });
    fireEvent.click(screen.getByRole('button', { name: /^decline document$/i }));
    expect(await screen.findByText('Document has expired')).toBeTruthy();
  });

  it('keeps the phase on refresh and starts a different session in reading mode', async () => {
    const { rerender } = render(view(makeSession()));
    await clickStart();
    rerender(view(makeSession({ envelope_title: 'New title' })));
    expect(await findNext()).toBeTruthy();
    rerender(view(makeSession({ envelope_id: 'env-2' }), 'second'));
    expect(await screen.findByRole('button', { name: START })).toBeTruthy();
  });
});
