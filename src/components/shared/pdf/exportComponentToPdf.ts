/**
 * PDF Export Utilities
 * Handles PDF generation from React components
 */

import { createRoot } from 'react-dom/client';
import { withNavigateWealthPrintTitle } from '../../../utils/pdfPrintTitle';

export interface PdfExportOptions {
  /** Legacy; used as fallback for print title when printTitle is omitted */
  filename?: string;
  /** Text after "Navigate Wealth - " for browser Save-as-PDF filename */
  printTitle?: string;
}

function resolvePrintTitleSuffix(options: PdfExportOptions): string {
  const explicit = options.printTitle?.trim();
  if (explicit) return explicit;
  const fn = options.filename?.trim();
  if (fn && !/^document\.pdf$/i.test(fn)) {
    return fn.replace(/\.pdf$/i, '').replace(/_/g, ' ');
  }
  return 'Document';
}

const PRINT_LAYER = 'nw-print-layer';

/**
 * On paper the exported document is the whole page. A layer fixed to the window
 * is cut after the first sheet, and the screen below it is printed as well. A
 * document with its own `@page` rule brings it along, and that one wins.
 */
const PRINT_CSS = `
@page { size: A4; margin: 12mm; }
@media print {
  html, body { height: auto !important; min-height: 0 !important; overflow: visible !important; }
  body > :not(.${PRINT_LAYER}) { display: none !important; }
  .${PRINT_LAYER} { position: static !important; width: auto !important; height: auto !important; }
  .${PRINT_LAYER} [data-slot='card-header'] { break-inside: avoid; break-after: avoid; }
  .${PRINT_LAYER} [data-slot='card-content'] > * { break-inside: avoid; }
  .${PRINT_LAYER} .grid > [data-slot='card'] { break-inside: avoid; }
}`;

export async function exportComponentToPdf(
  component: React.ReactElement,
  options: PdfExportOptions = {},
): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      // Create a temporary container
      const printContainer = document.createElement('div');
      printContainer.className = PRINT_LAYER;
      printContainer.style.position = 'fixed';
      printContainer.style.top = '0';
      printContainer.style.left = '0';
      printContainer.style.width = '100%';
      printContainer.style.height = '100%';
      printContainer.style.zIndex = '9999';
      printContainer.style.backgroundColor = 'white';
      printContainer.style.overflow = 'visible'; // Changed from 'auto' to 'visible' to prevent scrollbars

      const printRules = document.createElement('style');
      printRules.textContent = PRINT_CSS;
      document.head.appendChild(printRules);
      document.body.appendChild(printContainer);

      // Render the React component
      const root = createRoot(printContainer);
      root.render(component);

      const titleSuffix = resolvePrintTitleSuffix(options);

      // Wait for rendering to complete (longer timeout for complex documents)
      setTimeout(() => {
        withNavigateWealthPrintTitle(titleSuffix, () => window.print(), 1200);

        // Cleanup after print
        setTimeout(() => {
          root.unmount();
          printContainer.remove();
          printRules.remove();
          resolve();
        }, 500);
      }, 1500); // Increased from 1000ms to 1500ms for better rendering
    } catch (_error) {
      reject(new Error('Failed to generate PDF'));
    }
  });
}
