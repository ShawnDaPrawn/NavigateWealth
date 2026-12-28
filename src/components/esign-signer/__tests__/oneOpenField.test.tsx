/**
 * Typing into fields in place, on both signing screens, with the real field
 * components (SigningWorkflow.test.tsx stubs them out).
 *
 * On a dense form (rows about 18pt apart) the open field used to grow to at
 * least 28px and hide the row below, and two fields could be open at once:
 * the next required field was always drawn as an open box, and each field
 * kept its own "editing" flag, so tapping another field opened a second one.
 * The owner reported both on 2026-12-17.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@/test/utils';
import type { SignerSessionData } from '../types';

beforeAll(() => {
  const ctx2d = new Proxy(
    {},
    { get: (_t, key) => (key === 'measureText' ? () => ({ width: 0 }) : () => undefined) },
  );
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
    getDocument: vi.fn(() => ({
      promise: new Promise((resolve) => setTimeout(() => resolve(pdf), 25)),
      destroy: vi.fn(),
    })),
  };
});

vi.mock('../SignatureCanvas', () => ({
  SignatureCanvas: () => <div data-testid="signature-canvas-stub" />,
}));
vi.mock('../services/esignSignerService', () => ({
  esignSignerService: {
    saveSignerSignature: vi.fn(async () => ({ success: true })),
    pauseSigning: vi.fn(async () => ({ success: true })),
  },
  uploadAttachmentForSigner: vi.fn(),
}));

import { SigningWorkflow } from '../SigningWorkflow';
import { ESignWorkspace } from '../../../site/sections/ESignWorkspace';

/** Three plain text rows, 18pt high and 2pt apart, as on the consent form. */
const ROW_HEIGHT = 18;
const row = (id: string, y: number, required: boolean) => ({
  id,
  type: 'text' as const,
  page: 1,
  x: 40,
  y,
  width: 300,
  height: ROW_HEIGHT,
  required,
  signer_id: 'signer-1',
});

const consentRows: object[] = [
  row('cell', 40, true),
  row('email', 42.4, true),
  row('landline', 44.8, false),
];

function session(fields: object[]): SignerSessionData {
  return {
    envelope_id: 'env-1',
    envelope_title: 'Consent Form',
    signer_id: 'signer-1',
    signer_name: 'Ann Example',
    signer_email: 'ann@example.co',
    signer_status: 'otp_verified',
    otp_required: false,
    document_url: 'https://example.co/doc.pdf',
    page_count: 1,
    // y is a percent of the page: 18pt rows on an 842pt page are ~2.1% apart.
    fields,
  } as SignerSessionData;
}

const textboxes = () => screen.queryAllByRole('textbox') as HTMLInputElement[];
/** The row an open input belongs to, by its field box's top (percent). */
const rowOf = (input: HTMLElement) => parseFloat((input.parentElement as HTMLElement).style.top);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

describe.each([
  ['Navigator', ESignWorkspace],
  ['legacy', SigningWorkflow],
])('%s signing screen: one field open at a time, at its true size', (_name, Workspace) => {
  async function startSigning(fields = consentRows) {
    render(
      <Workspace
        lang="en"
        token="tok-1"
        sessionData={session(fields)}
        onComplete={vi.fn()}
        onReject={vi.fn()}
        submitSignature={vi.fn(async () => ({ success: true }))}
      />,
    );
    const ready = await waitFor(() => {
      const button = screen.getByRole('button', { name: /^start$/i }) as HTMLButtonElement;
      expect(button.disabled).toBe(false);
      return button;
    });
    fireEvent.click(ready);
    await waitFor(() => expect(textboxes()).toHaveLength(1));
  }

  it('opens the first required field in place, focused, and no taller than the field', async () => {
    await startSigning();
    const [box] = textboxes();
    expect(box).toBeTruthy();
    expect(document.activeElement).toBe(box);
    // Exactly the field's height as a share of the page; it used to be
    // max(<that>, 28px), which on an 18pt row covered the row below.
    expect((box!.parentElement as HTMLElement).style.height).toBe(`${(ROW_HEIGHT / 842) * 100}%`);
  });

  it('does not draw the next required field open until the signer goes to it', async () => {
    await startSigning();
    fireEvent.keyDown(textboxes()[0]!, { key: 'Escape' });
    // "cell" is still the next required field, but nothing is open.
    expect(textboxes()).toHaveLength(0);

    // Next moves on from "cell" (left empty) to "email", the next required row.
    fireEvent.click(screen.getByRole('button', { name: /^next field$/i }));
    await waitFor(() => expect(textboxes()).toHaveLength(1));
    expect(document.activeElement).toBe(textboxes()[0]);
    expect(rowOf(textboxes()[0]!)).toBe(42.4);
  });

  it('moves on to the next required field when Enter is pressed, then offers Finish', async () => {
    await startSigning();
    fireEvent.change(textboxes()[0]!, { target: { value: '082 555 0100' } });
    fireEvent.keyDown(textboxes()[0]!, { key: 'Enter' });

    await waitFor(() => expect(rowOf(textboxes()[0]!)).toBe(42.4));
    expect(document.activeElement).toBe(textboxes()[0]);
    fireEvent.change(textboxes()[0]!, { target: { value: 'ann@example.co' } });
    fireEvent.keyDown(textboxes()[0]!, { key: 'Enter' });

    // Both required rows are done: nothing opens (the optional row is left
    // alone) and the main button now finishes.
    await waitFor(() => expect(textboxes()).toHaveLength(0));
    expect(screen.getByRole('button', { name: /^finish$/i })).toBeTruthy();
  });

  it('lets the signer fill in a locked detail that arrived empty, and only that one', async () => {
    const locked = { metadata: { prefill: { token: 'client.id_number', locked: true } } };
    await startSigning([
      { ...row('name', 40, true), ...locked, value: 'Ann Example' },
      { ...row('id', 42.4, true), ...locked, value: '' },
    ]);
    expect(rowOf(textboxes()[0]!)).toBe(42.4);
    fireEvent.change(textboxes()[0]!, { target: { value: 'ID 100' } });
    fireEvent.keyDown(textboxes()[0]!, { key: 'Enter' });
    await waitFor(() => expect(textboxes()).toHaveLength(0));

    fireEvent.click(screen.getByText('Ann Example'));
    expect(textboxes()).toHaveLength(0);
    expect(screen.getByRole('button', { name: /^finish$/i })).toBeTruthy();
  });

  it('closes the open field when another is tapped, keeping what was typed', async () => {
    await startSigning();
    // iOS Safari leaves the input focused when a button is tapped, so no blur
    // arrives here: the typed value must still be kept.
    fireEvent.change(textboxes()[0]!, { target: { value: '082 555 0100' } });
    fireEvent.click(screen.getByRole('button', { name: 'text field, required' }));

    await waitFor(() => expect(textboxes()).toHaveLength(1));
    // Its name carries the text, or a screen reader could not say what was filled in.
    const filled = screen.getByRole('button', { name: 'text field, completed: 082 555 0100' });
    expect(filled.textContent).toContain('082 555 0100');

    // And a third: still only one open.
    fireEvent.click(screen.getByRole('button', { name: 'text field' }));
    await waitFor(() => expect(textboxes()).toHaveLength(1));
    expect(screen.getAllByRole('button', { name: /^text field/ })).toHaveLength(2);
  });

  it('keeps a value committed on blur and drops one abandoned with Escape', async () => {
    await startSigning();
    const [cell] = textboxes();
    fireEvent.change(cell!, { target: { value: 'kept' } });
    fireEvent.blur(cell!);
    await waitFor(() => expect(textboxes()).toHaveLength(0));

    fireEvent.click(screen.getByRole('button', { name: 'text field, required' }));
    await waitFor(() => expect(textboxes()).toHaveLength(1));
    fireEvent.change(textboxes()[0]!, { target: { value: 'dropped' } });
    fireEvent.keyDown(textboxes()[0]!, { key: 'Escape' });

    await waitFor(() => expect(textboxes()).toHaveLength(0));
    expect(document.body.textContent).toContain('kept');
    expect(document.body.textContent).not.toContain('dropped');
  });
});
