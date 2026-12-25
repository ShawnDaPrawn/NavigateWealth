import { useEffect } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LegalPage } from '../LegalPage';
import { VerifyDocumentPage } from '../VerifyDocumentPage';
import { LegalDocumentPage } from '../LegalDocumentPage';
import { LegalPdfQaPage } from '../LegalPdfQaPage';
import { LEGAL_PDF_QA_FIXTURES } from '../../shared/legalPdfQa';
import { LEGAL_PDF_RENDERER_STORAGE_KEY } from '../../shared/legalPdfRendererConfig';
import type { LegalPdfDocumentData } from '../../shared/LegalDocumentPdf';

vi.mock('@/site/design', () => ({ SITE_DESIGN: 'legacy' }));
vi.mock('../../seo/SEO', () => ({ SEO: () => null, createWebPageSchema: () => ({}) }));
vi.mock('../../shared/pdf', () => ({ BASE_PDF_CSS: '' }));
const preview = vi.hoisted(() =>
  vi.fn((_: { open: boolean; document: LegalPdfDocumentData }) => null),
);
vi.mock('../../shared/LegalDocumentPdfDialog', () => ({ LegalDocumentPdfDialog: preview }));

// Stand in for the asynchronous PDF layout, keeping the real page quality checks.
type LayoutProps = {
  document: LegalPdfDocumentData;
  onPagedRendererStateChange: (s: object) => void;
};
vi.mock('../../shared/LegalDocumentPdf', () => ({
  LegalDocumentPdfLayout: ({ document, onPagedRendererStateChange }: LayoutProps) => {
    useEffect(() => {
      onPagedRendererStateChange({ ready: true, activeRenderer: 'paged' });
    }, [document, onPagedRendererStateChange]);
    return (
      <>
        {document.title === 'Long policy' && (
          <div className="pagedjs_page">
            <div className="pagedjs_page_content">
              <h2>Stranded</h2>
            </div>
          </div>
        )}
        <div className="pagedjs_page">
          <div className="pagedjs_page_content">
            <p>{document.title}</p>
          </div>
        </div>
      </>
    );
  },
}));

const load = vi.fn();
const privacy = '/legal?section=privacy-data-protection';
const doc = {
  title: 'Notice',
  version: '2',
  effectiveDate: null,
  updatedAt: '2026-04-01',
  pdfConfig: { pageSize: 'A4', orientation: 'portrait' },
};
const available = (overrides: object = {}) =>
  Response.json({ available: true, document: { ...doc, ...overrides } });
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const back = () => screen.getByRole('link', { name: 'Back to legal hub' }).getAttribute('href');
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', load.mockReset());
  vi.stubGlobal('scrollTo', vi.fn());
});
afterEach(() => {
  localStorage.removeItem(LEGAL_PDF_RENDERER_STORAGE_KEY);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
function Hub() {
  const { search } = useLocation();
  return (
    <div>
      <output>{search}</output>
      <LegalPage />
    </div>
  );
}
function reader(slug = 'privacy-notice') {
  return render(
    <MemoryRouter initialEntries={['/legal/' + slug]}>
      <Routes>
        <Route path="/legal" element={<Hub />} />
        <Route path="/legal/:slug" element={<LegalDocumentPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('Legal hub and reader', () => {
  it('corrects invalid deep links and returns readers to the original document category', async () => {
    load.mockResolvedValueOnce(available({ contentHtml: '<p>Privacy terms</p>' }));
    reader('?section=unknown');
    expect(screen.getByText('?section=legal-notices')).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Privacy/ }));
    expect(screen.getByText('?section=privacy-data-protection')).toBeTruthy();
    const read = screen
      .getAllByRole('link', { name: 'Read' })
      .find((a) => a.getAttribute('href') === '/legal/privacy-notice');
    fireEvent.click(read!);
    expect(await screen.findByText('Privacy terms')).toBeTruthy();
    expect(back()).toBe(privacy);
    fireEvent.click(screen.getByRole('link', { name: 'Back to legal hub' }));
    expect(screen.getByText('Privacy Notice')).toBeTruthy();
  });

  it('renders block documents with escaped table text and passes sanitized content to PDF preview', async () => {
    const blocks = [
      { type: 'section_header', data: { number: '1.', title: 'A & B' } },
      { type: 'text', data: { content: '<p>Contents</p><script>hidden</script>' } },
      {
        type: 'table',
        data: {
          hasColumnHeaders: true,
          hasRowHeaders: true,
          columnHeaders: ['Fee'],
          rowHeaders: ['Plan'],
          rows: [{ cells: [{ value: '<Admin>' }] }],
        },
      },
      { type: 'page_break' },
      { type: 'signature', data: { signatories: [{}, { label: 'Witness' }] } },
      { type: 'unknown', data: { content: 'Ignored' } },
    ];
    load.mockResolvedValueOnce(available({ blocks }));
    reader();
    expect(await screen.findByText('1 section')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Fee' })).toBeTruthy();
    for (const text of ['Plan', '<Admin>', 'Signature', 'Witness', 'Legacy legal document'])
      expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByText('Ignored')).toBeNull();
    click('Download PDF');
    const { open, document: pdf } = preview.mock.lastCall![0];
    expect(open).toBe(true);
    expect(pdf).toMatchObject({
      ...doc,
      sectionLabel: 'Privacy & Data Protection',
      toc: [{ title: '1. A & B', level: 2 }],
    });
    expect(pdf.html).not.toContain('hidden');
    expect(pdf.html).toContain('&lt;Admin&gt;');
  });

  it('uses the desktop offset for nested sections and preserves the document URL', async () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((fn) => {
      fn(0);
      return 1;
    });
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const replace = vi.spyOn(history, 'replaceState').mockImplementation(() => {});
    load.mockResolvedValueOnce(
      available({
        contentHtml: '<h3>Details</h3>',
        toc: [{ id: 'terms', title: 'Section A', level: 3 }],
      }),
    );
    reader('unlisted');
    await screen.findByText('Details');
    const heading = screen.getByRole('heading', { name: 'Details' });
    vi.spyOn(heading, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 500, 50, 40));
    fireEvent.click(screen.getAllByRole('link', { name: 'Section A' }).at(-1)!);
    expect(replace).toHaveBeenCalledWith(null, '', '#terms');
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 320, behavior: 'smooth' });
    expect(back()).toBe('/legal?section=legal-notices');
  });

  it.each([
    ['privacy-notice', Response.json({ available: false }), /not available yet/, privacy],
    ['new', new Response(null, { status: 503 }), /Failed to fetch document \(503\)/, '/legal'],
  ] as const)('offers a route back for unavailable %s', async (slug, response, message, link) => {
    load.mockResolvedValueOnce(response);
    reader(slug);
    expect(await screen.findByText(message)).toBeTruthy();
    expect(back()).toBe(link);
    expect(screen.queryByText('Download PDF')).toBeNull();
  });

  it('uses stable navigation labels when legacy headings lack names or slug characters', async () => {
    const blocks = [{ type: 'section_header' }, { type: 'section_header', data: { title: '§' } }];
    load.mockResolvedValueOnce(available({ blocks }));
    reader();
    await screen.findByText('2 sections');
    for (const index of [1, 2]) expect(document.getElementById('section-' + index)).toBeTruthy();
  });

  it('shows a local error when opened without a slug', () => {
    render(<LegalDocumentPage />, { wrapper: MemoryRouter });
    expect(screen.getByText('Legal document not found')).toBeTruthy();
    expect(load).not.toHaveBeenCalled();
  });

  it('keeps incomplete blocks readable without inventing headings or table data', async () => {
    const blocks = [
      { type: 'text' },
      { type: 'table' },
      { type: 'signature' },
      { type: 'table', data: { hasRowHeaders: true, rows: [{}, { cells: [{}] }] } },
    ];
    load.mockResolvedValueOnce(available({ blocks, updatedAt: 'Pending' }));
    reader();
    expect(await screen.findByText(/does not have indexed sections/)).toBeTruthy();
    expect(screen.getByText('Pending')).toBeTruthy();
    expect(screen.getByRole('cell').textContent).toBe('');
  });
});

describe('Legal PDF checks', () => {
  it('runs the fixture suite, flags stranded headings and reuses cached previews', async () => {
    load.mockImplementation(async (url: string) =>
      available({ title: url.endsWith('/legal-conditions') ? 'Long policy' : 'Short policy' }),
    );
    render(<LegalPdfQaPage />, { wrapper: MemoryRouter });
    click('Run representative suite');
    expect(screen.getByText('Running suite').hasAttribute('disabled')).toBe(true);
    await waitFor(() => expect(load).toHaveBeenCalledTimes(LEGAL_PDF_QA_FIXTURES.length));
    expect(await screen.findByText('No QA warnings on this fixture run.')).toBeTruthy();
    click(/Legal Conditions & Disclosures/);
    expect(await screen.findByText(/strand headings on pages 1/)).toBeTruthy();
    expect(load).toHaveBeenCalledTimes(LEGAL_PDF_QA_FIXTURES.length);
  });

  it('reports failed and unavailable fixtures and retries the selected document', async () => {
    load
      .mockResolvedValueOnce(new Response(null, { status: 502 }))
      .mockResolvedValueOnce(Response.json({ available: false }))
      .mockResolvedValueOnce(available({ contentHtml: '<p>Terms</p>' }));
    render(<LegalPdfQaPage />, { wrapper: MemoryRouter });
    click(/Privacy Notice/);
    await screen.findByText('Fixture fetch failed (502)');
    click('Re-run selected');
    await screen.findByText('Fixture is not publicly available');
    click('Re-run selected');
    await screen.findByText('No QA warnings on this fixture run.');
    expect(load.mock.calls.every(([url]) => url.endsWith('/privacy-notice'))).toBe(true);
  });

  it('applies and clears renderer overrides on this browser', () => {
    render(<LegalPdfQaPage />, { wrapper: MemoryRouter });
    for (const mode of ['legacy', 'paged']) {
      click('Force ' + mode + ' locally');
      expect(localStorage.getItem(LEGAL_PDF_RENDERER_STORAGE_KEY)).toBe(mode);
    }
    click('Clear local override');
    expect(localStorage.getItem(LEGAL_PDF_RENDERER_STORAGE_KEY)).toBeNull();
  });
});

const verify = vi.hoisted(() => vi.fn());
vi.mock('../../admin/modules/esign', () => ({ esignApi: { verifyDocumentHash: verify } }));
describe('Local PDF verification', () => {
  const arrayBuffer = async () => new Uint8Array([12, 42]).buffer;
  const pdf = { name: 'Agreement.PDF', size: 1024, arrayBuffer };
  beforeEach(() => {
    const digest = vi.fn(async () => new Uint8Array([0, 10, 255]).buffer);
    vi.stubGlobal('crypto', { subtle: { digest } });
    render(<VerifyDocumentPage />);
  });

  it('checks only the fingerprint and clears signer information between dropped documents', async () => {
    verify
      .mockResolvedValueOnce({
        verified: true,
        matchType: 'signed',
        envelope: { title: 'Contract', status: 'completed', createdAt: '2026-01-01' },
        signers: [
          { name: 'Sam', role: 'Owner', status: 'signed' },
          { name: 'Lee', status: 'pending' },
        ],
      })
      .mockResolvedValueOnce({ verified: false, message: 'Unknown document' });
    const drop = () => {
      const zone = screen.getByText(/Drop your PDF here/);
      fireEvent.dragOver(zone);
      fireEvent.dragLeave(zone);
      fireEvent.drop(zone, { dataTransfer: { files: [pdf] } });
    };
    drop();
    expect(await screen.findByText('Signed Copy')).toBeTruthy();
    expect(crypto.subtle.digest).toHaveBeenCalledWith('SHA-256', await arrayBuffer());
    expect(verify.mock.calls[0]).toEqual(['000aff']);
    for (const text of ['Contract', 'Sam', 'Owner', 'pending', 'Signed', 'Agreement.PDF (1.0 KB)'])
      expect(screen.getByText(text)).toBeTruthy();
    click('Verify Another Document');
    drop();
    expect(await screen.findByText('Unknown document')).toBeTruthy();
    expect(screen.queryByText('Sam')).toBeNull();
    click('Try Another Document');
    expect(screen.getByText('Upload Document')).toBeTruthy();
  });

  it('rejects non-PDF selections and permits another attempt with an original', async () => {
    const select = (file: object) =>
      fireEvent.change(document.querySelector('input[type=file]')!, { target: { files: [file] } });
    select({ name: 'image.png' });
    expect(screen.getByText('Please upload a PDF file.')).toBeTruthy();
    expect(verify).not.toHaveBeenCalled();
    click('Try Again');
    verify.mockResolvedValueOnce({ verified: true, matchType: 'original' });
    select(pdf);
    expect(await screen.findByText('Original')).toBeTruthy();
    expect(screen.queryByText('Signers')).toBeNull();
  });
});
