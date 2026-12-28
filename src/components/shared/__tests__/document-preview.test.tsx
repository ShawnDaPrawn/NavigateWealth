import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PriorEntry } from '../../esign-signer/PriorEntry';
import { analyzeLegalPagedPreview } from '../legalPdfQa';
import { printPdfPreview } from '../pdf/pdfPrint';
import { exportComponentToPdf } from '../pdf/exportComponentToPdf';
import { generateAndDownloadPDF } from '../../../utils/pdfGenerator';

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('scales previous entries to the PDF page and never presents an attachment reference', () => {
  const field = {
    id: 'box',
    page: 1,
    type: 'checkbox' as const,
    x: 10,
    y: 30,
    width: 100,
    height: 20,
    value: 'checked',
  };
  const { rerender, container } = render(
    <PriorEntry field={field} pageWidthPts={500} pageHeightPts={400} />,
  );
  const box = screen.getByLabelText('Completed by an earlier signer');
  expect(box.textContent).toBe('X');
  expect([box.style.left, box.style.top, box.style.width, box.style.height]).toEqual([
    '10%',
    '30%',
    '20%',
    '5%',
  ]);
  for (const [type, value] of [
    ['checkbox', 'false'],
    ['text', ''],
    ['text', 'attachment:private'],
    ['attachment', 'private'],
  ] as const) {
    rerender(<PriorEntry field={{ ...field, type, value }} />);
    expect(container.childElementCount).toBe(0);
  }
  const image = 'data:image/png;base64,YQ==';
  rerender(<PriorEntry field={{ ...field, type: 'signature', value: image }} />);
  expect(screen.getByLabelText('Signed by an earlier signer').querySelector('img')?.src).toBe(
    image,
  );
});

it('reports nonterminal gaps and stranded headings, and flags overflow even on the final page', () => {
  const root = document.createElement('div');
  for (const [content, bottom] of [
    ['<h2>Next</h2>', 100],
    ['<p>Clause</p>', 830],
    ['<p>Signed</p>', 50],
  ] as const) {
    const page = document.createElement('div');
    page.className = 'pagedjs_page';
    page.innerHTML = '<div class="pagedjs_page_content">' + content + '</div>';
    root.append(page);
    const area = page.firstElementChild!;
    vi.spyOn(area, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 600, 800));
    vi.spyOn(area.firstElementChild!, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 600, bottom),
    );
  }
  const report = analyzeLegalPagedPreview(root);
  expect(report).toMatchObject({
    pageCount: 3,
    largeGapPages: [1],
    overflowPages: [2],
    headingTailPages: [1],
  });
  expect(report.warnings).toHaveLength(3);
  expect(report.metrics[1].fillRatio).toBe(1);
  root.lastElementChild?.remove();
  expect(analyzeLegalPagedPreview(root).overflowPages).toEqual([2]);
});

it('prints only the preview, escapes the window title and closes the desktop popup after printing', async () => {
  vi.useFakeTimers();
  const popup = {
    document: { open: vi.fn(), write: vi.fn(), close: vi.fn() },
    focus: vi.fn(),
    print: vi.fn(),
    close: vi.fn(),
  };
  vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
  const root = document.createElement('div');
  root.innerHTML =
    '<button>Private control</button><section class="pdf-preview-container">Document body</section>';
  const options = {
    root,
    title: 'A & B',
    pageSize: 'A4',
    orientation: 'portrait',
    layoutCss: '',
  } as const;
  expect(printPdfPreview(options)).toBe(true);
  const markup = popup.document.write.mock.calls[0][0];
  expect(markup).toContain('A &amp; B');
  expect(markup).toContain('Document body');
  expect(markup).not.toContain('Private control');
  await vi.advanceTimersByTimeAsync(300);
  expect(popup.print).toHaveBeenCalledOnce();
  expect(popup.close).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1000);
  expect(popup.close).toHaveBeenCalledOnce();
  vi.mocked(window.open).mockReturnValue(null);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(printPdfPreview(options)).toBe(false);
});

it('uses a readable title for component exports, then restores the page and removes its temporary content', async () => {
  vi.useFakeTimers();
  const original = document.title;
  const print = vi.spyOn(window, 'print').mockImplementation(() => {
    expect(document.title).toBe('Navigate Wealth - Advice Record');
  });
  let pending: Promise<void>;
  act(() => {
    pending = exportComponentToPdf(<p>Advice sheet</p>, { filename: 'Advice_Record.pdf' });
  });
  expect(screen.getByText('Advice sheet')).toBeTruthy();
  // The rules that hide the rest of the app on paper last as long as the document.
  const rules = () => document.head.textContent!.includes('body > :not(.nw-print-layer)');
  expect(rules()).toBe(true);
  act(() => {
    vi.advanceTimersByTime(3000);
  });
  await pending!;
  expect(rules()).toBe(false);
  expect(print).toHaveBeenCalledOnce();
  expect(screen.queryByText('Advice sheet')).toBeNull();
  expect(document.title).toBe(original);
});

it('labels an exported portfolio with the client and reporting period and releases the hidden report', async () => {
  const original = document.title;
  const print = vi.spyOn(window, 'print').mockImplementation(() => {
    expect(document.title).toBe('Navigate Wealth - Portfolio Report - Example (2026-01-01)');
  });
  const children = document.body.childElementCount;
  await act(async () => {
    await generateAndDownloadPDF({
      clientName: 'Example',
      clientId: '1',
      age: 40,
      email: 'test@example.test',
      phone: '',
      adviserName: 'Adviser',
      adviserEmail: '',
      adviserPhone: '',
      adviserFSP: '',
      portfolioValue: 15000,
      monthlyPremiums: 100,
      cashbackValue: 0,
      cashbackProjected: 0,
      products: { life: [], retirement: [], investment: [], medicalAid: [], shortTerm: [] },
      aiInsights: { strengths: [], opportunities: [], recommendations: [] },
      reportDate: '2026-01-01',
      nextReviewDate: '2027-01-01',
    });
  });
  expect(print).toHaveBeenCalledOnce();
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1600));
  });
  expect(document.title).toBe(original);
  expect(document.body.childElementCount).toBe(children);
});
