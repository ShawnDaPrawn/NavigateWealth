/**
 * A document's own colours, set on the root and again on each page: on screen
 * the admin theme gives these names to its components inside a preview, and
 * `--muted` is a background there. Without the second one the letterhead, the
 * dates and the licence line under a page are almost the colour of the paper,
 * also in a PDF that is made from the preview.
 */
export const DOCUMENT_COLOURS = `
      --text: #111827;
      --muted: #6b7280;
      --border: #e5e7eb;
      --soft: #f9fafb;`;
