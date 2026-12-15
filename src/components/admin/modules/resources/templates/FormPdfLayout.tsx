/**
 * The page of a built form: the masthead (full-size logo, the firm's
 * registration and a navy title band) on page one, a running head on later
 * pages, the regulatory footer and page number on every page, and the margins
 * from `formDocument.ts`. The look itself is `formSheet.ts`.
 *
 * It uses the class names of the shared BasePdfLayout (`pdf-page`,
 * `pdf-content`, `pdf-footer`), so the print window and the PDF export treat
 * it exactly as they treat every other document.
 */
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { BASE_PDF_CSS } from '../../../../shared/pdf';
import { COMPANY } from '../../../../../config/companyFacts';
import { DocumentLogo } from './DocumentLogo';
import { FORM_DOC_CSS, FORM_PAGE_MM } from './formDocument';
import { FORM_FOOTER_TEXT, FORM_SHEET_CSS, formIssueDate } from './formSheet';

/** The stylesheets a form's page needs, in order. */
export const FORM_PAGE_CSS = BASE_PDF_CSS + FORM_DOC_CSS + FORM_SHEET_CSS;

/** Page one: who we are, and what this document is. */
export function FormLetterhead({ docTitle, issueDate }: { docTitle: string; issueDate: string }) {
  return (
    <div className="nwf-letterhead">
      <div className="nwf-masthead">
        <DocumentLogo heightMm={FORM_PAGE_MM.masthead} />
        <div className="nwf-firm">
          <strong>{COMPANY.legalName}</strong> t/a {COMPANY.tradingName}
          <br />
          Authorised Financial Services Provider · FSP {COMPANY.fspNumber}
          <br />
          Reg. {COMPANY.registrationNumber} · {COMPANY.phone.display}
          <br />
          {COMPANY.email}
        </div>
      </div>
      <div className="nwf-titleband">
        <h1>{docTitle || 'Document'}</h1>
        <span className="nwf-meta">
          Issue date <strong>{issueDate}</strong>
        </span>
      </div>
    </div>
  );
}

/** Later pages: the logo, small, and the document's name. */
export function FormRunningHead({ docTitle }: { docTitle: string }) {
  return (
    <div className="nw-running-head">
      <DocumentLogo heightMm={FORM_PAGE_MM.runningLogo} />
      <span className="nw-running-title">{docTitle}</span>
    </div>
  );
}

export function FormFooter({ pageNum, totalPages }: { pageNum: number; totalPages: number }) {
  return (
    <footer className="pdf-footer">
      <div className="footer-row">
        <div className="footer-page">
          Page {pageNum} of {totalPages}
        </div>
        <div className="footer-text">{FORM_FOOTER_TEXT}</div>
      </div>
    </footer>
  );
}

export function FormPdfLayout({
  pages,
  docTitle = 'Document',
  issueDate,
  measure,
}: {
  pages: ReactNode[];
  docTitle?: string;
  issueDate?: string;
  /** The off-screen measuring copy (a `BlockMeasurer`), kept inside the preview so it shares its styles. */
  measure?: ReactNode;
}) {
  const date = issueDate || formIssueDate();
  return (
    <div className="contents">
      <style dangerouslySetInnerHTML={{ __html: BASE_PDF_CSS }} />
      <style dangerouslySetInnerHTML={{ __html: FORM_DOC_CSS + FORM_SHEET_CSS }} />
      <div className="pdf-preview-container" style={{ position: 'relative' }}>
        <div className="pdf-viewport">
          {pages.map((content, index) => (
            <div className="pdf-page nw-form-page" key={index}>
              <div className="pdf-content">
                {index === 0 ? (
                  <FormLetterhead docTitle={docTitle} issueDate={date} />
                ) : (
                  <FormRunningHead docTitle={docTitle} />
                )}
                <main>{content}</main>
                <FormFooter pageNum={index + 1} totalPages={pages.length} />
              </div>
            </div>
          ))}
        </div>
        {measure}
      </div>
    </div>
  );
}

export interface FormMeasurement {
  /** Height of each block by id, in pixels, including the space above it. */
  heights: Record<string, number>;
  /** Room for blocks on page one and on later pages, in pixels. */
  firstCapacity: number;
  restCapacity: number;
}

/** Leave a little air above the footer rather than filling a page to the last pixel. */
const SAFETY_MM = 2;

/**
 * Lays every block out once, off screen and at the page's real width, and
 * reports how tall each one is and how much room a page has. Nothing is
 * reported where there is no layout (tests, a hidden tab): the form then
 * breaks only at its "page break" blocks.
 */
export function BlockMeasurer({
  items,
  docTitle,
  onMeasured,
}: {
  items: Array<{ id: string; className?: string; node: ReactNode }>;
  docTitle: string;
  onMeasured: (measurement: FormMeasurement) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const report = useRef(onMeasured);
  report.current = onMeasured;

  const measureNow = () => {
    const el = root.current;
    if (!el) return;
    const px = (name: string) =>
      el.querySelector<HTMLElement>(`[data-measure="${name}"]`)?.offsetHeight ?? 0;
    const perMm = px('mm') / 100;
    if (!perMm) return;
    const list = el.querySelector<HTMLElement>('[data-measure="list"]');
    const rows = Array.from(el.querySelectorAll<HTMLElement>('[data-measure-id]'));
    const heights: Record<string, number> = {};
    rows.forEach((row, index) => {
      const end = rows[index + 1]?.offsetTop ?? list?.offsetHeight ?? row.offsetTop;
      heights[row.dataset.measureId ?? ''] = Math.max(0, end - row.offsetTop);
    });
    const body = (297 - FORM_PAGE_MM.top - FORM_PAGE_MM.contentBottom - SAFETY_MM) * perMm;
    report.current({
      heights,
      firstCapacity: body - px('letterhead'),
      restCapacity: body - px('running'),
    });
  };

  // After every render: the blocks or the client's details may have changed.
  // The parent ignores a report that says what the last one said.
  useLayoutEffect(measureNow);

  return (
    <div className="nw-form-measure" aria-hidden="true" ref={root} onLoadCapture={measureNow}>
      <div className="nw-form-page">
        <div className="pdf-content">
          <div data-measure="mm" style={{ height: '100mm' }} />
          <div data-measure="letterhead" style={{ display: 'flow-root' }}>
            <FormLetterhead docTitle={docTitle} issueDate={formIssueDate()} />
          </div>
          <div data-measure="running" style={{ display: 'flow-root' }}>
            <FormRunningHead docTitle={docTitle} />
          </div>
          <main>
            <div data-measure="list" style={{ position: 'relative', display: 'flow-root' }}>
              {items.map((item) => (
                <div key={item.id} data-measure-id={item.id} className={item.className}>
                  {item.node}
                </div>
              ))}
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
