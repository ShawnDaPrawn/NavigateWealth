import { lazy } from 'react';

/** The legal document window. It brings the PDF layouts and the HTML cleaner with it. */
export const LegalDocumentWindow = lazy(() =>
  import('./LegalDocumentViewer').then((m) => ({ default: m.LegalDocumentDialog })),
);
