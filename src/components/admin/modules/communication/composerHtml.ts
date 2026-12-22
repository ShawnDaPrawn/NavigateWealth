import DOMPurify from 'dompurify';

/**
 * Clean composer HTML on its way out: into a preview or the send request.
 *
 * Never use it on the value handed back to the editor. DOMPurify writes quotes
 * and links differently from Quill, so the editor would see a change it did
 * not make, reset itself and report another one, for ever.
 */
export function sanitizeComposerHtml(html: string): string {
  return DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
}
