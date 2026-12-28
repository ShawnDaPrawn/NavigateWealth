import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@/test/utils';
import { PDFViewer } from '../PDFViewer';
import type { EsignField } from '../../types';

// jsdom has no worker or layout engine. Keep the real viewer, zoom, placement
// math and recipient resolution and supply only the PDF and browser geometry.
const getDocument = vi.hoisted(() => vi.fn());
vi.mock('pdfjs-dist', () => ({ GlobalWorkerOptions: {}, getDocument }));
vi.mock('@/utils/logger', () => ({ logger: { info: vi.fn() } }));

const url = '/example.pdf';
const sizes = [
  { pageNumber: 1, width: 400, height: 800 },
  { pageNumber: 2, width: 800, height: 400 },
];
const signers = [
  { recipientKey: 'sam', name: 'Sam', email: 'family@example.com', otpRequired: true },
  { recipientKey: 'lee', name: 'Lee', email: 'family@example.com', otpRequired: true },
];
const first: EsignField = {
  id: 'a',
  envelope_id: 'draft',
  signer_id: 'sam',
  page: 1,
  type: 'text',
  x: 10,
  y: 10,
  width: 80,
  height: 40,
  required: true,
  metadata: { label: 'Full name' },
  created_at: '2026-04-01',
  updated_at: '2026-04-01',
};
const second: EsignField = { ...first, id: 'b', signer_id: 'lee', x: 60, y: 60, type: 'checkbox' };
const reverse: EsignField = { ...first, id: 'c', page: 2, type: 'initials', metadata: {} };
const fields = [first, second, reverse];

function pdf() {
  const cancel = vi.fn();
  const paint = vi.fn(() => ({ cancel, promise: Promise.resolve() }));
  return {
    numPages: sizes.length,
    getPage: async (index: number) => {
      const { width, height } = sizes[index - 1];
      return {
        getViewport: ({ scale }: { scale: number }) => ({
          width: width * scale,
          height: height * scale,
        }),
        render: paint,
      };
    },
    paint,
    cancel,
  };
}

beforeEach(() => {
  getDocument
    .mockReset()
    .mockReturnValue({ promise: Promise.resolve(pdf()), destroy: vi.fn(async () => {}) });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    {} as CanvasRenderingContext2D,
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function openViewer(props: ComponentProps<typeof PDFViewer>) {
  const view = render(<PDFViewer documentUrl={url} fields={fields} signers={signers} {...props} />);
  const page = (await screen.findByText('Page 1')).closest<HTMLElement>('.page-container')!;
  vi.spyOn(page, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 30, 400, 800));
  return { ...view, page };
}

describe('e-sign document loading and zoom', () => {
  it('shows the load error and can open a replacement document', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { rerender } = render(<PDFViewer />);
    screen.getByText('No document uploaded');
    expect(getDocument).not.toHaveBeenCalled();
    getDocument.mockReturnValueOnce({
      promise: Promise.reject(new Error('Expired link')),
      destroy: vi.fn(async () => {}),
    });
    rerender(<PDFViewer documentUrl="/expired.pdf" />);
    await screen.findByText('Failed to load document');
    expect(screen.queryByText('Expired link')).toBeNull();
    expect(screen.queryByText('Page 1')).toBeNull();
    rerender(<PDFViewer documentUrl={url} />);
    await screen.findByText('2 pages total');
    expect(screen.queryByText('Expired link')).toBeNull();
  });

  it('discards a slow previous document without replacing the active page list', async () => {
    const slow = Promise.withResolvers<ReturnType<typeof pdf>>();
    const obsolete = pdf();
    const pages = vi.fn();
    const destroy = vi.fn(async () => {});
    getDocument.mockReturnValueOnce({ promise: slow.promise, destroy });
    const { rerender } = render(<PDFViewer documentUrl="/first.pdf" onPageCount={pages} />);
    screen.getByText('Loading PDF...');
    rerender(<PDFViewer documentUrl={url} onPageCount={pages} />);
    await screen.findByText('2 pages total');
    await act(async () => slow.resolve(obsolete));
    expect(destroy).toHaveBeenCalledOnce();
    expect(pages).toHaveBeenCalledExactlyOnceWith(2);
  });

  it('keeps the native CSS page size as the bitmap zooms and cancels obsolete render tasks', async () => {
    const doc = pdf();
    const destroy = vi.fn(async () => {});
    getDocument.mockReturnValueOnce({ promise: Promise.resolve(doc), destroy });
    vi.stubGlobal('devicePixelRatio', 2);
    const context: Partial<CanvasRenderingContext2D> = {};
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(
      context as CanvasRenderingContext2D,
    );
    const onPageSizes = vi.fn();
    const { page, unmount } = await openViewer({ onPageSizes });
    expect(onPageSizes).toHaveBeenCalledExactlyOnceWith(sizes);
    expect(getDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        url,
        withCredentials: false,
        standardFontDataUrl: '/pdfjs/standard_fonts/',
      }),
    );
    const canvas = page.querySelector('canvas')!;
    await waitFor(() => expect(doc.paint).toHaveBeenCalledTimes(2));
    expect([canvas.width, canvas.height]).toEqual([800, 1600]);
    expect(doc.paint).toHaveBeenCalledWith(
      expect.objectContaining({ canvas, canvasContext: context, transform: [2, 0, 0, 2, 0, 0] }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    await waitFor(() => expect(canvas.width).toBe(720));
    await waitFor(() => expect(doc.paint).toHaveBeenCalledTimes(4));
    expect(canvas.height).toBe(1440);
    expect([canvas.style.width, canvas.style.height]).toEqual(['400px', '800px']);
    expect(doc.cancel).toHaveBeenCalledTimes(2);
    unmount();
    expect(doc.cancel).toHaveBeenCalledTimes(4);
    expect(destroy).toHaveBeenCalledOnce();
  });

  it('fits the widest page and zooms on a pinch while leaving normal scrolling alone', async () => {
    const onToggleFullScreen = vi.fn();
    const { page } = await openViewer({ onToggleFullScreen });
    const viewport = page.closest('.overflow-auto')!;
    Object.defineProperty(viewport, 'clientWidth', { value: 464 });
    fireEvent.click(screen.getByRole('button', { name: 'Fit width' }));
    screen.getByText('50%');
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    screen.getByText('67%');
    expect(fireEvent.wheel(page, { deltaY: 100 })).toBe(true);
    screen.getByText('67%');
    expect(fireEvent.wheel(page, { deltaY: -1000, ctrlKey: true })).toBe(false);
    screen.getByText('300%');
    fireEvent.click(screen.getByRole('button', { name: 'Enter full screen' }));
    expect(onToggleFullScreen).toHaveBeenCalledOnce();
  });
});

describe('e-sign field interactions', () => {
  it('filters by recipient key with a shared email and distinguishes selection from deletion', async () => {
    const onFieldClick = vi.fn();
    const onFieldDelete = vi.fn();
    const { page } = await openViewer({
      visibleSignerIds: new Set(['lee']),
      onFieldClick,
      onFieldDelete,
    });
    screen.getByText(/Lee — Full name/);
    expect(screen.queryByText('FULL NAME')).toBeNull();
    fireEvent.click(screen.getByText('☐'), { shiftKey: true, ctrlKey: true });
    expect(onFieldClick).toHaveBeenCalledExactlyOnceWith(second, {
      shiftKey: true,
      metaOrCtrl: true,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Delete field' }));
    expect(onFieldDelete).toHaveBeenCalledExactlyOnceWith('b');
    expect(onFieldClick).toHaveBeenCalledOnce();
    fireEvent.click(page);
    expect(onFieldClick).toHaveBeenLastCalledWith(null);
  });

  it('centers a drop on the scaled page, preserves preset metadata and clamps it at the edges', async () => {
    const onFieldPlace = vi.fn();
    const { page } = await openViewer({ selectedSignerId: 'sam', onFieldPlace });
    vi.mocked(page.getBoundingClientRect).mockReturnValue(new DOMRect(20, 30, 200, 400));
    const dataTransfer = { getData: vi.fn(), dropEffect: 'none' };
    fireEvent.dragOver(page, { dataTransfer });
    screen.getByText('Drop field here');
    expect(dataTransfer.dropEffect).toBe('copy');
    // MouseEvent provides pointer coordinates when jsdom lacks DragEvent.
    function drop(clientX: number, clientY: number, data: object) {
      dataTransfer.getData.mockReturnValue(JSON.stringify(data));
      const event = new MouseEvent('drop', { bubbles: true, clientX, clientY, altKey: true });
      fireEvent(page, Object.assign(event, { dataTransfer }));
    }
    drop(120, 230, {
      fieldType: 'text',
      metadata: { label: 'City' },
      defaultValue: 'Durban',
      required: false,
    });
    expect(onFieldPlace).toHaveBeenLastCalledWith({
      page: 1,
      signer_id: 'sam',
      type: 'text',
      metadata: { label: 'City' },
      value: 'Durban',
      width: 200,
      height: 40,
      x: 25,
      y: 47.5,
      required: false,
    });
    expect(screen.queryByText('Drop field here')).toBeNull();
    drop(220, 430, { fieldType: 'signature', signerId: 'lee' });
    expect(onFieldPlace).toHaveBeenLastCalledWith({
      page: 1,
      signer_id: 'lee',
      type: 'signature',
      width: 200,
      height: 60,
      x: 50,
      y: 92.5,
      required: true,
    });
  });

  it('moves selected fields on the same page together, clamping each box and ending one undo step', async () => {
    const onFieldUpdate = vi.fn();
    const onInteractionEnd = vi.fn();
    await openViewer({
      selectedFieldIds: new Set(['a', 'b', 'c']),
      onFieldUpdate,
      onInteractionEnd,
    });
    fireEvent.mouseDown(screen.getByText('FULL NAME'), { clientX: 60, clientY: 110 });
    fireEvent.mouseMove(document, { clientX: 100, clientY: 190 });
    fireEvent.mouseMove(document, { clientX: 260, clientY: 510 });
    fireEvent.mouseUp(document);
    fireEvent.mouseMove(document, { clientX: 500, clientY: 500 });
    expect(onFieldUpdate.mock.calls).toEqual([
      ['a', { x: 20, y: 20 }],
      ['b', { x: 70, y: 70 }],
      ['a', { x: 60, y: 60 }],
      ['b', { x: 80, y: 95 }],
    ]);
    expect(onInteractionEnd).toHaveBeenCalledOnce();
  });

  it('keeps the opposite corner fixed during a top-left resize with snapping disabled', async () => {
    const onFieldUpdate = vi.fn();
    const onInteractionEnd = vi.fn();
    const { page } = await openViewer({ selectedFieldId: 'a', onFieldUpdate, onInteractionEnd });
    const handle = page.querySelector('[data-resize-handle="nw"]')!;
    fireEvent.mouseDown(handle, { clientX: 60, clientY: 110 });
    fireEvent.mouseMove(document, { clientX: 50, clientY: 90, altKey: true });
    fireEvent.mouseUp(document);
    expect(onFieldUpdate).toHaveBeenCalledExactlyOnceWith('a', {
      x: 7.5,
      y: 7.5,
      width: 90,
      height: 60,
    });
    expect(onInteractionEnd).toHaveBeenCalledOnce();
  });

  it('selects by center within a reverse marquee on one page and deselects on a click', async () => {
    const onMarqueeSelect = vi.fn();
    const { page } = await openViewer({ onMarqueeSelect });
    fireEvent.mouseDown(page, { clientX: 264, clientY: 600, shiftKey: true });
    fireEvent.mouseMove(document, { clientX: 20, clientY: 30 });
    fireEvent.mouseUp(document);
    expect(onMarqueeSelect).toHaveBeenCalledWith(['a'], { shiftKey: true, metaOrCtrl: false });
    fireEvent.mouseDown(page, { clientX: 20, clientY: 30 });
    fireEvent.mouseUp(document);
    expect(onMarqueeSelect).toHaveBeenLastCalledWith([], { shiftKey: false, metaOrCtrl: false });
  });

  it('uses PDF points for keyboard moves across page sizes and Alt for resizing', async () => {
    const onFieldUpdate = vi.fn();
    const onInteractionEnd = vi.fn();
    const { page } = await openViewer({
      selectedFieldIds: new Set(['a', 'c']),
      onFieldUpdate,
      onInteractionEnd,
    });
    fireEvent.keyDown(page, { key: 'ArrowRight', shiftKey: true });
    fireEvent.keyUp(page, { key: 'ArrowRight' });
    fireEvent.keyDown(page, { key: 'ArrowUp', altKey: true });
    fireEvent.keyUp(page, { key: 'ArrowUp' });
    expect(onFieldUpdate.mock.calls).toEqual([
      ['a', { x: 12.5, y: 10 }],
      ['c', { x: 11.25, y: 10 }],
      ['a', { width: 80, height: 39 }],
      ['c', { width: 80, height: 39 }],
    ]);
    expect(onInteractionEnd).toHaveBeenCalledTimes(2);
  });

  it('keeps the fields visible in read-only mode without accepting edits', async () => {
    const onFieldUpdate = vi.fn();
    const onFieldPlace = vi.fn();
    const { page } = await openViewer({
      readOnly: true,
      selectedFieldId: 'a',
      onFieldDelete: vi.fn(),
      onFieldPlace,
      onFieldUpdate,
    });
    expect(screen.queryByRole('button', { name: 'Delete field' })).toBeNull();
    expect(page.querySelector('[data-resize-handle]')).toBeNull();
    fireEvent.keyDown(page, { key: 'ArrowDown' });
    fireEvent.mouseDown(screen.getByText('FULL NAME'));
    fireEvent.mouseMove(document, { clientX: 100, clientY: 100 });
    fireEvent.mouseUp(document);
    fireEvent.drop(page, { dataTransfer: { getData: () => '{"fieldType":"text"}' } });
    expect(onFieldUpdate).not.toHaveBeenCalled();
    expect(onFieldPlace).not.toHaveBeenCalled();
  });
});
