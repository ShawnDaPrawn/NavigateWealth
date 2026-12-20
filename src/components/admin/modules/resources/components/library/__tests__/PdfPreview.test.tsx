/**
 * An uploaded form's pages. A filled copy is fetched again (the window regains
 * focus after a minute), so the preview gets new bytes while it stays mounted:
 * it shows the new pages only, never the old ones, revoked, ahead of them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

const pageCounts = new Map<Uint8Array, number>();

vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: 'pdf.worker.js' }));
vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: { workerSrc: 'pdf.worker.js' },
  getDocument: ({ data }: { data: Uint8Array }) => {
    const numPages = [...pageCounts].find(([bytes]) => bytes[0] === data[0])?.[1] ?? 1;
    // A count below one: a PDF pdf.js cannot open.
    if (numPages < 1) {
      return { promise: Promise.reject(new Error('Invalid PDF')), destroy: async () => undefined };
    }
    return {
      promise: Promise.resolve({
        numPages,
        getPage: async () => ({
          getViewport: ({ scale }: { scale: number }) => ({
            width: 595 * scale,
            height: 842 * scale,
          }),
          render: () => ({ promise: Promise.resolve() }),
          cleanup: () => undefined,
        }),
      }),
      destroy: async () => undefined,
    };
  },
}));

import { PdfPreview } from '../PdfPreview';

let made = 0;
const revoked = new Set<string>();

beforeEach(() => {
  made = 0;
  revoked.clear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    {} as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) =>
    done(new Blob(['page'], { type: 'image/png' })),
  );
  URL.createObjectURL = vi.fn(() => `blob:page-${++made}`);
  URL.revokeObjectURL = vi.fn((url: string) => void revoked.add(url));
});

afterEach(() => {
  vi.restoreAllMocks();
  pageCounts.clear();
});

describe('PdfPreview', () => {
  it('draws each page of the PDF it is given', async () => {
    const blank = new Uint8Array([1]);
    pageCounts.set(blank, 2);
    render(<PdfPreview bytes={blank} title="Allan Gray application" />);

    await waitFor(() => expect(screen.getAllByRole('img')).toHaveLength(2));
    expect(screen.getByAltText('Allan Gray application, page 2 of 2')).toBeTruthy();
  });

  it('shows only the new pages when the bytes change under the same key', async () => {
    const first = new Uint8Array([1]);
    const again = new Uint8Array([2]);
    pageCounts.set(first, 2);
    pageCounts.set(again, 3);

    const view = render(<PdfPreview bytes={first} title="Allan Gray application" />);
    await waitFor(() => expect(screen.getAllByRole('img')).toHaveLength(2));

    view.rerender(<PdfPreview bytes={again} title="Allan Gray application" />);
    await waitFor(() =>
      expect(screen.getByAltText('Allan Gray application, page 3 of 3')).toBeTruthy(),
    );

    const shown = screen.getAllByRole('img');
    expect(shown.map((img) => img.getAttribute('alt'))).toEqual([
      'Allan Gray application, page 1 of 3',
      'Allan Gray application, page 2 of 3',
      'Allan Gray application, page 3 of 3',
    ]);
    for (const img of shown) {
      expect(revoked.has(img.getAttribute('src') ?? '')).toBe(false);
    }
  });

  it('as sheets, puts each page on a sheet and says when every page is drawn', async () => {
    const application = new Uint8Array([3]);
    pageCounts.set(application, 2);
    const states: string[] = [];
    const view = render(
      <PdfPreview
        bytes={application}
        title="Allan Gray application"
        sheets
        onStateChange={(state) => states.push(state)}
      />,
    );

    await waitFor(() => expect(states.at(-1)).toBe('drawn'));
    expect(states[0]).toBe('drawing');
    const sheets = view.container.querySelectorAll('.nw-pdf-sheets > .nw-pdf-sheet');
    expect(sheets).toHaveLength(2);
    expect(sheets[1].querySelector('img')?.getAttribute('alt')).toBe(
      'Allan Gray application, page 2 of 2',
    );
  });

  it('as sheets, says it failed when the PDF cannot be drawn, and why the forms cannot download', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = new Uint8Array([4]);
    pageCounts.set(broken, 0);
    const states: string[] = [];
    render(
      <PdfPreview
        bytes={broken}
        title="Allan Gray application"
        sheets
        onStateChange={(state) => states.push(state)}
      />,
    );

    await waitFor(() => expect(states.at(-1)).toBe('failed'));
    expect(screen.getByRole('status').textContent).toBe(
      'The pages of Allan Gray application could not be drawn, so the forms cannot download together. Open it on its own page to download it.',
    );
  });
});
