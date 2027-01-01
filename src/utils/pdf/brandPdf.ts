/**
 * The shared PDF style (`src/shared/brand/pdfStyle.ts`), and jsPDF itself for
 * the documents the app makes in the browser.
 */
import type { AutoTable } from '@/shared/brand/pdfStyle';

export * from '@/shared/brand/pdfStyle';

/** Loads jsPDF and AutoTable, on the click that asks for the file. */
export async function loadPdf(): Promise<{
  JsPdf: typeof import('jspdf').jsPDF;
  autoTable: AutoTable;
}> {
  const [{ jsPDF: JsPdf }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  return { JsPdf, autoTable: autoTable as AutoTable };
}
