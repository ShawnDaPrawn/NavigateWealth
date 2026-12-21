/**
 * Saving a signature can open the initials next (Start / Next field). The
 * dialog may still be fading out when it opens again, so the same pad would
 * be reused: it must start fresh for the initials, not keep the name typed or
 * the strokes drawn for the signature.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { render, screen, fireEvent } from '@/test/utils';
import { SignatureDialog } from '../steps/SignatureDialog';
import type { SignerField } from '../types';

beforeAll(() => {
  const ctx2d = new Proxy(
    {},
    { get: (_t, key) => (key === 'measureText' ? () => ({ width: 0 }) : () => undefined) },
  );
  HTMLCanvasElement.prototype.getContext = vi.fn(
    () => ctx2d,
  ) as unknown as HTMLCanvasElement['getContext'];
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const field = (id: string, type: SignerField['type']) =>
  ({ id, type, page: 1, x: 0, y: 0, width: 100, height: 30, required: true }) as SignerField;

const view = (currentField: SignerField) => (
  <SignatureDialog
    open
    onOpenChange={vi.fn()}
    currentField={currentField}
    onCancel={vi.fn()}
    onSave={vi.fn()}
    signatures={[]}
    adoptedSignature={null}
    adoptedInitials={null}
    signerName="Ann Example"
  />
);

async function typed(noun: 'signature' | 'initials') {
  const tab = screen.getByRole('tab', { name: /type/i });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
  return (await screen.findByLabelText(`Type your ${noun}`)) as HTMLInputElement;
}

describe('SignatureDialog', () => {
  it('gives the initials a fresh pad when they follow a signature in the same dialog', async () => {
    const { rerender } = render(view(field('sig', 'signature')));
    const signature = await typed('signature');
    expect(signature.value).toBe('Ann Example');
    fireEvent.change(signature, { target: { value: 'A. Example' } });

    rerender(view(field('init', 'initials')));
    expect((await typed('initials')).value).toBe('AE');
  });
});
