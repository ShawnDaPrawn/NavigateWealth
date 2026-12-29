/**
 * Rules for printing a document of unknown length. They stand after
 * BASE_PDF_CSS, which BasePdfLayout brings along in its own markup.
 *
 * That style sheet draws forms: a `.pdf-page` is one sheet of A4, its footer
 * stands at the foot of it, and what does not fit is cut off without a word.
 * With these rules the page runs on over as many sheets as it needs. Every
 * sheet has a margin that a printer can print to and its own number, and the
 * footer closes the document. (A browser without page counters prints no
 * number.)
 */
export const FLOWING_SHEETS_CSS = `
    @page {
      size: A4;
      margin: 10mm 0 14mm;
      @bottom-right {
        content: "Page " counter(page) " of " counter(pages);
        padding: 3mm 10mm 0 0;
        vertical-align: top;
        font: 8px "Inter", "Segoe UI", Arial, sans-serif;
        color: #6b7280;
      }
    }

    html, body { height: auto !important; margin: 0; padding: 0; background: #ffffff; }

    .pdf-page {
      height: auto !important;
      min-height: 0 !important;
      margin: 0 !important;
      border: none !important;
      box-shadow: none !important;
      overflow: visible !important;
      break-after: auto !important;
    }

    .pdf-content {
      height: auto !important;
      padding: 0 var(--margin-right) 0 var(--margin-left) !important;
    }

    /* The footer goes to the next sheet together with what stands before it.
       Chrome does that for neighbours only, so the text must not be in a box of its own. */
    .pdf-content > main { display: contents; }

    .pdf-footer {
      position: static !important;
      height: auto !important;
      margin-top: 4mm;
      padding-top: 2mm;
      break-before: avoid;
      break-inside: avoid;
    }

    .footer-page { display: none !important; }
`;
