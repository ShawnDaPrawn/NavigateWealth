import { act, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import {
  LegalDocumentPdfDownloadSurface,
  LegalDocumentPdfLayout,
  type LegalPdfDocumentData,
} from '../LegalDocumentPdf';
import {
  clearStoredLegalPdfRendererOverride,
  setStoredLegalPdfRendererOverride,
} from '../legalPdfRendererConfig';
import { exportPdfFromPreview } from '../pdf';

// jsdom cannot lay out paged media. Feed the actual print source back into the
// host as a single page, leaving sanitisation and marker rendering to the app.
const preview = vi.hoisted(() =>
  vi.fn<(content: DocumentFragment, styles: unknown, host: HTMLElement) => Promise<void>>(),
);
vi.mock('pagedjs', () => ({
  Previewer: class {
    preview = preview;
  },
}));
vi.mock('../pdf', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../pdf')>()),
  exportPdfFromPreview: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

const policy: LegalPdfDocumentData = {
  title: 'Privacy policy',
  version: '1.1',
  html: '<h2>Retention</h2><p>Keep records for five years.</p>',
  effectiveDate: '2025-06-01',
  updatedAt: '2026-06-03T12:00:00',
};

beforeEach(() => {
  vi.resetAllMocks();
  preview.mockImplementation(async (content, _styles, host) => {
    const page = document.createElement('div');
    page.className = 'pagedjs_page';
    page.append(content);
    host.append(page);
  });
});

afterEach(() => {
  clearStoredLegalPdfRendererOverride();
  vi.restoreAllMocks();
});

describe('legacy legal preview', () => {
  it('respects manual page breaks, cleans imported markup, and keeps headings linkable', () => {
    const html = `
      <h1>Scope</h1><p onclick="void 0">Client data</p>
      <script>untrusted</script>
      <hr>
      <h2>Retention</h2><blockquote>Five years</blockquote>
      <ul><li>Archive</li></ul>
      <div class="legal-page-break"></div>
      <h3>Consent</h3><section class="legal-signatures">Client signature</section>
    `;
    const { container } = render(
      <LegalDocumentPdfLayout document={{ ...policy, html }} rendererVersion="legacy" />,
    );
    const pages = container.querySelectorAll<HTMLElement>('.pdf-page');
    expect(pages).toHaveLength(3);
    expect(within(pages[0]).getByText('03 June 2026')).toBeTruthy();
    expect(within(pages[0]).getByText('Client data').hasAttribute('onclick')).toBe(false);
    expect(container.querySelector('script')).toBeNull();
    expect(within(pages[1]).getByText('Five years')).toBeTruthy();
    expect(within(pages[1]).getByRole('listitem').textContent).toBe('Archive');
    expect(within(pages[2]).getByText('Client signature')).toBeTruthy();
    expect(screen.getByText('Retention').id).toBeTruthy();
    pages.forEach((page, index) =>
      expect(within(page).getByText(`Page ${index + 1} of 3`)).toBeTruthy(),
    );
    expect(document.querySelector('.legal-pdf-measure-host')).toBeNull();
  });

  it.each([
    ['A4', [8, 8, 1]],
    ['A3', [12, 5]],
  ] as const)(
    'repeats the header and preserves all rows when splitting a long %s table',
    (pageSize, rowCounts) => {
      const labels = Array.from({ length: 17 }, (_, i) => `Term ${i + 1}`);
      const html = `<table><thead><tr><th>Clause</th></tr></thead><tbody>${labels.map((label) => `<tr><td>${label}</td></tr>`).join('')}</tbody></table>`;
      render(
        <LegalDocumentPdfLayout
          document={{ ...policy, html, pdfConfig: { pageSize, orientation: 'portrait' } }}
          rendererVersion="legacy"
        />,
      );
      const tables = screen.getAllByRole('table');
      expect(tables.map((t) => within(t).getAllByRole('cell').length)).toEqual(rowCounts);
      expect(screen.getAllByRole('columnheader', { name: 'Clause' })).toHaveLength(tables.length);
      expect(screen.getAllByRole('cell').map((cell) => cell.textContent)).toEqual(labels);
    },
  );

  it('moves overflowing paragraphs to the next page without dropping inline emphasis or lines', () => {
    const height = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, 0, 300, 500));
    const html = '<p><strong>First</strong><br>Second<br><br>Third<br>Fourth<br><em>Fifth</em></p>';
    const { container } = render(
      <LegalDocumentPdfLayout document={{ ...policy, html }} rendererVersion="legacy" />,
    );
    height.mockRestore();
    const pages = container.querySelectorAll('.legal-pdf-body');
    expect(pages).toHaveLength(2);
    expect(pages[0].querySelector('strong')?.textContent).toBe('First');
    expect(pages[0].textContent).toBe('FirstSecondThirdFourth');
    expect(pages[1].querySelector('em')?.textContent).toBe('Fifth');
  });
});

describe('paged legal preview', () => {
  it('preserves numbering, nested bullets and the preferred heading anchor', async () => {
    const state = vi.fn();
    const html = `<h2>Consent</h2>
      <ol start="4"><li>Purpose</li><li data-item-num="9">Scope<ul><li>Child</li></ul></li></ol>
      <ul><li>Review</li></ul><hr>`;
    const { container, unmount } = render(
      <LegalDocumentPdfLayout
        document={{ ...policy, html, toc: [{ title: 'Consent', level: 2, id: 'consent-rules' }] }}
        rendererVersion="paged"
        onPagedRendererStateChange={state}
      />,
    );
    expect(screen.getByText(/Building paged legal preview/)).toBeTruthy();
    await waitFor(() =>
      expect(state).toHaveBeenLastCalledWith({ ready: true, error: null, activeRenderer: 'paged' }),
    );
    expect(container.querySelector('#consent-rules')?.textContent).toBe('Consent');
    const markers = Array.from(container.querySelectorAll('.legal-pdf-list-marker'));
    expect(markers.map((item) => item.textContent)).toEqual(['4.', '9.', '◦', '•']);
    expect(markers.every((item) => item.getAttribute('aria-hidden') === 'true')).toBe(true);
    unmount();
    expect(state).toHaveBeenLastCalledWith({ ready: false, error: null, activeRenderer: 'paged' });
  });

  it('keeps the document readable and reports the fallback if the paged renderer fails', async () => {
    preview.mockRejectedValueOnce(new Error('Page layout unavailable'));
    const state = vi.fn();
    const { container } = render(
      <LegalDocumentPdfLayout
        document={policy}
        rendererVersion="paged"
        onPagedRendererStateChange={state}
      />,
    );
    await screen.findByText(/Page layout unavailable/);
    expect(container.querySelector('.pdf-page')?.textContent).toContain(
      'Keep records for five years.',
    );
    expect(state).toHaveBeenLastCalledWith({
      ready: true,
      error: 'Page layout unavailable',
      activeRenderer: 'legacy',
    });
  });
});

describe('legal PDF download', () => {
  it('waits for pagination, exports each request once and reports completion', async () => {
    setStoredLegalPdfRendererOverride('paged');
    const ready = Promise.withResolvers<void>();
    preview.mockReturnValueOnce(ready.promise);
    const onDownloadStateChange = vi.fn();
    const props = {
      document: { ...policy, pdfConfig: { pageSize: 'A3', orientation: 'landscape' } as const },
      requestId: 1,
      onDownloadStateChange,
    };
    const { rerender } = render(<LegalDocumentPdfDownloadSurface {...props} requestId={0} />);
    expect(preview).not.toHaveBeenCalled();
    rerender(<LegalDocumentPdfDownloadSurface {...props} />);
    await waitFor(() => expect(preview).toHaveBeenCalledOnce());
    expect(exportPdfFromPreview).not.toHaveBeenCalled();
    await act(async () => ready.resolve());
    await waitFor(() =>
      expect(onDownloadStateChange).toHaveBeenLastCalledWith({
        active: false,
        completedRequestId: 1,
      }),
    );
    expect(onDownloadStateChange).toHaveBeenNthCalledWith(1, { active: true });
    expect(exportPdfFromPreview).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Privacy policy',
        pageSize: 'A3',
        orientation: 'landscape',
        pageSelector: '.pagedjs_page',
      }),
    );
    rerender(<LegalDocumentPdfDownloadSurface {...props} />);
    expect(exportPdfFromPreview).toHaveBeenCalledOnce();
    rerender(<LegalDocumentPdfDownloadSurface {...props} requestId={2} />);
    await waitFor(() =>
      expect(onDownloadStateChange).toHaveBeenLastCalledWith({
        active: false,
        completedRequestId: 2,
      }),
    );
    expect(exportPdfFromPreview).toHaveBeenCalledTimes(2);
  });

  it('reports failed legacy downloads and allows a new request', async () => {
    setStoredLegalPdfRendererOverride('legacy');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(exportPdfFromPreview).mockRejectedValueOnce(new Error('Out of memory'));
    const state = vi.fn();
    const { rerender } = render(
      <LegalDocumentPdfDownloadSurface
        document={policy}
        requestId={4}
        onDownloadStateChange={state}
      />,
    );
    await waitFor(() =>
      expect(state).toHaveBeenLastCalledWith({ active: false, completedRequestId: 4 }),
    );
    expect(toast.error).toHaveBeenCalledWith('PDF download failed: Out of memory');
    expect(exportPdfFromPreview).toHaveBeenCalledWith(
      expect.objectContaining({ pageSelector: '.pdf-page', pageSize: 'A4' }),
    );
    rerender(
      <LegalDocumentPdfDownloadSurface
        document={policy}
        requestId={5}
        onDownloadStateChange={state}
      />,
    );
    await waitFor(() =>
      expect(state).toHaveBeenLastCalledWith({ active: false, completedRequestId: 5 }),
    );
    expect(toast.error).toHaveBeenCalledOnce();
    expect(exportPdfFromPreview).toHaveBeenCalledTimes(2);
  });
});
