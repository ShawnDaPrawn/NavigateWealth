import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@/test/utils';
import { PageManagerDialog } from '../PageManagerDialog';

// The real window and the real reading of the document; only the PDF library
// (jsdom has no worker) and the server's answers are made up.
const { getDocument, api, toast } = vi.hoisted(() => ({
  getDocument: vi.fn(),
  api: {
    listEnvelopeDocuments: vi.fn(),
    getPageManifest: vi.fn(),
    savePageManifest: vi.fn(),
    clearPageManifest: vi.fn(),
    materializePagePreview: vi.fn(),
  },
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('pdfjs-dist', () => ({ GlobalWorkerOptions: {}, getDocument }));
vi.mock('../../api', () => ({ esignApi: api }));
vi.mock('sonner', () => ({ toast }));

/** Four upright pages; the second already lies on its side in the file. */
const drawn = vi.fn();
const pdf = {
  numPages: 4,
  getPage: async (number: number) => ({
    rotate: number === 2 ? 90 : 0,
    getViewport: ({ scale, rotation = 0 }: { scale: number; rotation?: number }) => {
      const [width, height] = rotation % 180 === 0 ? [600, 800] : [800, 600];
      return { width: width * scale, height: height * scale, rotation };
    },
    render: ({ viewport }: { viewport: { rotation: number } }) => {
      drawn(number, viewport.rotation);
      return { promise: Promise.resolve(), cancel: vi.fn() };
    },
  }),
};

const onApplied = vi.fn();
const onClose = vi.fn();
const pages = (...list: Array<[number, number?]>) => ({
  version: 1,
  pages: list.map(([sourcePage, rotation = 0]) => ({ sourcePage, rotation })),
});

beforeEach(() => {
  vi.clearAllMocks();
  getDocument.mockReturnValue({ promise: Promise.resolve(pdf), destroy: async () => {} });
  // The record of an older upload can hold a wrong number of pages.
  api.listEnvelopeDocuments.mockResolvedValue({
    documents: [{ document_id: 'mandate', page_count: 1, url: '/mandate.pdf' }],
  });
  api.getPageManifest.mockResolvedValue({ manifest: null });
  api.savePageManifest.mockResolvedValue({ success: true });
  api.clearPageManifest.mockResolvedValue({ success: true });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    {} as CanvasRenderingContext2D,
  );
});
afterEach(() => vi.restoreAllMocks());

const dialog = () => (
  <PageManagerDialog open onClose={onClose} onApplied={onApplied} envelopeId="envelope" />
);
async function open() {
  render(dialog());
  await screen.findByRole('list', { name: 'Pages' });
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const card = (place: number) => screen.getAllByRole('listitem')[place - 1];
const shown = () =>
  screen.getAllByRole('listitem').map((item) => item.querySelector('p')!.textContent);

describe('the pages of a document before it is sent', () => {
  it('shows every page, turned the way it will be sent', async () => {
    await open();
    await waitFor(() => expect(drawn.mock.calls).toEqual([[1, 0], [2, 90], [3, 0], [4, 0]])); // prettier-ignore
    expect(screen.getByRole<HTMLCanvasElement>('img', { name: 'Page 1' }).height).toBe(320);
    expect(screen.queryByText(/removed/)).toBeNull();

    press('Turn page 2');
    await waitFor(() => expect(drawn).toHaveBeenLastCalledWith(2, 180));
    press('Turn page 1');
    await waitFor(() => expect(drawn).toHaveBeenLastCalledWith(1, 90));
    expect(screen.getByRole<HTMLCanvasElement>('img', { name: 'Page 1' }).width).toBe(320);
  });

  it('moves a page with the keyboard, which stays on that page', async () => {
    await open();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Move page 1 earlier' }).disabled).toBe(true); // prettier-ignore
    press('Move page 2 later');
    expect(shown()).toEqual(['Page 1', 'Page 2 (was 3)', 'Page 3 (was 2)', 'Page 4']);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Move page 3 later' }));
    press('Move page 3 later');
    // At the end it cannot go further, so the way back has the focus.
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Move page 4 earlier' }),
    );
    press('Save changes');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.savePageManifest).toHaveBeenCalledWith('envelope', pages([1], [3], [4], [2]));
    expect(onApplied).toHaveBeenCalledWith(4, { 1: 1, 2: 4, 3: 2, 4: 3 });
  });

  it('moves a page that is dragged onto another, and takes nothing else', async () => {
    await open();
    const dataTransfer = { setData: vi.fn(), effectAllowed: '' };
    // Something dragged in from outside is not a page.
    expect(fireEvent.dragOver(card(3), { dataTransfer })).toBe(true);
    fireEvent.drop(card(3), { dataTransfer });
    expect(shown()).toEqual(['Page 1', 'Page 2', 'Page 3', 'Page 4']);

    fireEvent.dragStart(card(4), { dataTransfer });
    expect(fireEvent.dragOver(card(1), { dataTransfer })).toBe(false);
    fireEvent.drop(card(1), { dataTransfer });
    expect(shown()).toEqual(['Page 1 (was 4)', 'Page 2 (was 1)', 'Page 3 (was 2)', 'Page 4 (was 3)']); // prettier-ignore
  });

  it('names the pages that are removed, and keeps at least one', async () => {
    await open();
    press('Remove page 4');
    press('Remove page 2');
    screen.getByText('Pages removed:');
    screen.getByText(/2, 4\. Fields on a removed page are not sent\./);
    press('Remove page 1');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Remove page 1' }).disabled).toBe(true); // prettier-ignore
    press('Save changes');
    await waitFor(() => expect(onApplied).toHaveBeenCalledWith(1, { 1: null, 2: null, 3: 1, 4: null })); // prettier-ignore
  });

  it('opens with the stored changes, and takes them back as a whole', async () => {
    api.getPageManifest.mockResolvedValue({ manifest: pages([3, 90], [1]) });
    await open();
    expect(shown()).toEqual(['Page 1 (was 3)', 'Page 2 (was 1)']);
    await waitFor(() => expect(drawn.mock.calls).toEqual([[3, 90], [1, 0]])); // prettier-ignore
    const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Save changes' });
    expect(save.disabled).toBe(true);

    press('Reset to original');
    expect(shown()).toEqual(['Page 1', 'Page 2', 'Page 3', 'Page 4']);
    fireEvent.click(save);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    // Nothing is left to apply, so the file is sent as it was uploaded.
    expect(api.clearPageManifest).toHaveBeenCalledWith('envelope');
    expect(api.savePageManifest).not.toHaveBeenCalled();
    expect(onApplied).not.toHaveBeenCalled();
  });

  it('shows the document that the envelope has now, with every page of the file', async () => {
    await open();
    expect(api.listEnvelopeDocuments).toHaveBeenCalledWith('envelope');
    expect(getDocument.mock.calls).toEqual([[expect.objectContaining({ url: '/mandate.pdf' })]]);
    expect(shown()).toHaveLength(4);
  });

  it.each([
    ['the stored changes', () => api.getPageManifest.mockRejectedValueOnce(new Error('offline'))],
    ['the documents', () => api.listEnvelopeDocuments.mockRejectedValueOnce(new Error('offline'))],
    ['its file', () => api.listEnvelopeDocuments.mockResolvedValueOnce({ documents: [{}] })],
    [
      'the file, whose link has ended',
      () =>
        getDocument.mockReturnValueOnce({
          promise: Promise.reject(new Error('expired')),
          destroy: async () => {},
        }),
    ],
  ])('says so when it cannot load %s, and asks for everything again', async (_, fail) => {
    fail();
    render(dialog());
    const failure = await screen.findByRole('alert');
    within(failure).getByText('Could not load the pages');
    // Nothing can be moved or removed unseen.
    expect(screen.queryByRole('list', { name: 'Pages' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();

    api.listEnvelopeDocuments.mockResolvedValue({ documents: [{ url: '/mandate.pdf?fresh' }] });
    fireEvent.click(within(failure).getByRole('button', { name: 'Try again' }));
    await screen.findByRole('list', { name: 'Pages' });
    expect(getDocument).toHaveBeenLastCalledWith(
      expect.objectContaining({ url: '/mandate.pdf?fresh' }),
    );
    expect(shown()).toHaveLength(4);
  });

  it('previews the changed pages, until they change again', async () => {
    api.materializePagePreview.mockResolvedValue({ url: 'https://files.example/preview.pdf' });
    await open();
    press('Remove page 1');
    press('Preview');
    const preview = await screen.findByTitle<HTMLIFrameElement>('Preview');
    expect(preview.src).toBe('https://files.example/preview.pdf');
    expect(api.materializePagePreview).toHaveBeenCalledWith('envelope', pages([2], [3], [4]));
    press('Turn page 1');
    expect(screen.queryByTitle('Preview')).toBeNull();
  });

  it('keeps the changes when saving or previewing fails, and says why', async () => {
    api.savePageManifest.mockRejectedValue(new Error('The change could not be saved.'));
    api.materializePagePreview.mockRejectedValue(new Error('The preview could not be made.'));
    await open();
    press('Turn page 1');
    press('Preview');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('The preview could not be made.'));
    press('Save changes');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('The change could not be saved.'));
    expect(onClose).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save changes' }).disabled).toBe(false)); // prettier-ignore
  });
});
