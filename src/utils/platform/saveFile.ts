import { UTF8_MARK } from '../../shared/formatting/csv';

/**
 * Hands the person a file the page already holds in memory, such as a PDF
 * fetched with their session, under the name given.
 *
 * New screens save a file through this instead of building a download link
 * of their own (GUIDELINES §8.8). In the store app a download of this kind
 * does nothing yet (docs/architecture/mobile-app.md); when that is handled it
 * is handled here, for every caller at once.
 */
export function saveFile(file: Blob, fileName: string): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // The download reads the address after the click returns. Free it later.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** The same for a CSV file, made with `toCsv`. */
export function saveCsv(csv: string, fileName: string): void {
  saveFile(new Blob([UTF8_MARK, csv], { type: 'text/csv;charset=utf-8' }), fileName);
}
