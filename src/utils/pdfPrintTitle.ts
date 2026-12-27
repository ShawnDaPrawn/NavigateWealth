/**
 * Consistent "Save as PDF" / print-dialog naming across the app.
 * Browsers typically suggest a filename from the printed document's <title>.
 */

/** Visible document title for HTML <title> (escape with escapeHtmlText before injecting). */
export function navigateWealthPdfDocumentTitle(documentTitle: string | null | undefined): string {
  const trimmed = (documentTitle ?? '').trim();
  const suffix = trimmed.length > 0 ? trimmed : 'Document';
  return `Navigate Wealth - ${suffix}`;
}

/** Safe for HTML text / <title> content. */
export function escapeHtmlText(s: string): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** A copy of a record in which every string is safe to place in HTML. */
export function escapeHtmlDeep<T>(value: T): T {
  if (typeof value === 'string') return escapeHtmlText(value) as T;
  if (Array.isArray(value)) return value.map(escapeHtmlDeep) as T;
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, escapeHtmlDeep(item)]),
  ) as T;
}

/** Windows/macOS filename body (no extension); keeps spaces, strips illegal characters. */
export function sanitizeWindowsFileName(name: string): string {
  const cleaned = String(name)
    .replace(/[/\\:*?"<>|]+/g, '-')
    // eslint-disable-next-line no-control-regex -- intentionally strips control characters from filenames to ensure filesystem compatibility
    .replace(/[\u0000-\u001f]/g, '')
    .replace(/^\.+/, '')
    .trim();
  return cleaned.length > 0 ? cleaned : 'Document';
}

export function navigateWealthPdfSaveFileName(documentTitle: string | null | undefined): string {
  return `${sanitizeWindowsFileName(navigateWealthPdfDocumentTitle(documentTitle))}.pdf`;
}

/**
 * Sets document.title for the browser print / Save-as-PDF filename hint, runs printFn, then restores the previous title.
 */
export function withNavigateWealthPrintTitle(
  documentTitleSuffix: string | null | undefined,
  printFn: () => void,
  restoreAfterMs = 1000,
): void {
  const prev = document.title;
  document.title = navigateWealthPdfDocumentTitle(documentTitleSuffix);
  printFn();
  window.setTimeout(() => {
    document.title = prev;
  }, restoreAfterMs);
}
