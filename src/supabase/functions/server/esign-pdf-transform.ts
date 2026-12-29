/**
 * E-Signature PDF Transformation Manifest (Phase 3.3)
 * ============================================================================
 * The studio lets a sender reorder, delete, and rotate pages of an uploaded
 * PDF *before* sending. We don't mutate the original — that would break the
 * legal chain-of-custody (the original document hash is the basis for the
 * envelope's audit trail).
 *
 * Instead, we persist a **transformation manifest** alongside the envelope
 * that describes the desired output:
 *
 *   manifest = {
 *     version: 1,
 *     pages: [
 *       { sourcePage: 3, rotation: 0   },   // first page of new doc
 *       { sourcePage: 1, rotation: 90  },   // second page, rotated CW
 *       { sourcePage: 5, rotation: 180 },
 *       // page 2 and 4 of the original are deleted
 *     ],
 *   }
 *
 * Materialisation happens once, server-side, when the envelope is sent for
 * signature: we apply the manifest to the original PDF, hash the output,
 * and store the materialised PDF as the *signing* document (the original
 * remains in storage for audit).
 *
 * The studio keeps showing the pages as they were uploaded, so the fields are
 * placed on those. `moveFields` puts them on the changed pages: a field follows
 * its page, stays on its spot when the page is turned, and goes with a page that
 * is removed (the studio warns about that).
 * ============================================================================
 */

import { PDFDocument, degrees } from 'npm:pdf-lib@1.17.1';
import { createModuleLogger } from './stderr-logger.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { pageFrame } from './esign-page-frame.ts';

const log = createModuleLogger('esign-pdf-transform');

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export type RotationDegrees = 0 | 90 | 180 | 270;

export interface ManifestPage {
  /** 1-based index into the original PDF's page list. */
  sourcePage: number;
  /** Clockwise rotation applied to the page on output. */
  rotation: RotationDegrees;
}

export interface PageManifest {
  /** Schema version — bump when the shape changes. */
  version: 1;
  /** Ordered list of pages in the output document. */
  pages: ManifestPage[];
  /** Optional human-readable note shown in the audit log. */
  note?: string;
}

/** Where a page of the original went, how far it was turned, and its size as shown now. */
interface PlacedPage {
  page: number;
  turned: RotationDegrees;
  width: number;
  height: number;
}

export interface ApplyManifestResult {
  pdfBuffer: Uint8Array;
  pageCount: number;
  /** old-page (1-based) → new-page (1-based) | null if deleted. */
  pageMap: Record<number, number | null>;
  /** old-page (1-based) → what `moveFields` needs. A deleted page has no entry. */
  placed: Record<number, PlacedPage>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Validation
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Reject obviously broken manifests up front so we don't open the source
 * PDF for nothing. Returns `null` if valid, or an error string for the
 * route to return to the client.
 */
export function validateManifest(manifest: unknown, sourcePageCount: number): string | null {
  if (!manifest || typeof manifest !== 'object') return 'Manifest must be an object';
  const m = manifest as Partial<PageManifest>;
  if (m.version !== 1) return `Unsupported manifest version: ${m.version}`;
  if (!Array.isArray(m.pages)) return 'Manifest.pages must be an array';
  if (m.pages.length === 0) return 'Manifest.pages must contain at least one page';
  if (m.pages.length > 1000) return 'Manifest.pages exceeds 1000-page limit';

  const seen = new Set<number>();
  for (let i = 0; i < m.pages.length; i++) {
    const p = m.pages[i];
    if (!p || typeof p !== 'object') return `pages[${i}] must be an object`;
    if (!Number.isInteger(p.sourcePage) || p.sourcePage < 1 || p.sourcePage > sourcePageCount) {
      return `pages[${i}].sourcePage must be 1..${sourcePageCount} (got ${p.sourcePage})`;
    }
    if (![0, 90, 180, 270].includes(p.rotation as number)) {
      return `pages[${i}].rotation must be 0, 90, 180, or 270`;
    }
    // Allow duplicates (a page can appear more than once — useful for
    // appending a copy of the cover page) but warn on more than 5 dupes.
    if (seen.has(p.sourcePage)) {
      log.warn(`Manifest re-uses source page ${p.sourcePage} at index ${i}`);
    }
    seen.add(p.sourcePage);
  }
  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Application
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Build a new PDF by copying the source pages in the order described by
 * the manifest, rotating each as specified.
 *
 * The first occurrence of each original page wins the `pageMap` entry —
 * subsequent duplicates get the same mapping so field-placement remap is
 * deterministic.
 */
export async function applyManifest(
  sourcePdf: Uint8Array,
  manifest: PageManifest,
): Promise<ApplyManifestResult> {
  try {
    const src = await PDFDocument.load(sourcePdf, { ignoreEncryption: true });
    const totalSrcPages = src.getPageCount();

    const validationErr = validateManifest(manifest, totalSrcPages);
    if (validationErr) throw new Error(validationErr);

    const out = await PDFDocument.create();
    const pageMap: ApplyManifestResult['pageMap'] = {};
    const placed: ApplyManifestResult['placed'] = {};

    // Initialise every original page as deleted; flip to a real index
    // when we encounter it in the manifest.
    for (let p = 1; p <= totalSrcPages; p++) pageMap[p] = null;

    // In one go: copied one by one, each page brings its own copy of the logo and
    // the fonts that they share, and a long document grows past what storage takes.
    const copies = await out.copyPages(
      src,
      manifest.pages.map(({ sourcePage }) => sourcePage - 1),
    );
    for (let i = 0; i < manifest.pages.length; i++) {
      const { sourcePage, rotation } = manifest.pages[i];
      const copied = copies[i];
      // Apply *additional* rotation on top of any existing page rotation
      // so a page already rotated 90° in the original ends up at the
      // expected absolute orientation.
      if (rotation !== 0) {
        const existing = copied.getRotation().angle;
        copied.setRotation(degrees((existing + rotation) % 360));
      }
      out.addPage(copied);
      // Only map the *first* occurrence so field remap is stable.
      if (pageMap[sourcePage] === null) {
        pageMap[sourcePage] = i + 1;
        const { width, height } = pageFrame(copied.getCropBox(), copied.getRotation().angle);
        placed[sourcePage] = { page: i + 1, turned: rotation, width, height };
      }
    }

    const pdfBuffer = await out.save();
    log.info(
      `Materialised manifest: ${totalSrcPages} → ${manifest.pages.length} pages (${pdfBuffer.byteLength} bytes)`,
    );
    return { pdfBuffer, pageCount: manifest.pages.length, pageMap, placed };
  } catch (err) {
    log.error('Failed to apply page manifest:', err);
    throw new Error(`Failed to apply page manifest: ${getErrMsg(err)}`, { cause: err });
  }
}

/** Left and top edge in percent of the page as shown, width and height in points. */
interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The left and top edge of a box after its page was turned: its middle stays on
 * the same spot of the page, and it keeps its size, so that what is written in
 * it reads upright.
 */
function spotAfterTurn(box: Box, { turned, width, height }: PlacedPage) {
  const sideways = turned === 90 || turned === 270;
  const x = (box.x / 100) * (sideways ? height : width) + box.width / 2;
  const y = (box.y / 100) * (sideways ? width : height) + box.height / 2;
  let middle = [x, y];
  if (turned === 90) middle = [width - y, x];
  if (turned === 180) middle = [width - x, height - y];
  if (turned === 270) middle = [y, height - x];
  const inside = (centre: number, size: number, room: number) =>
    (Math.max(0, Math.min(centre - size / 2, room - size)) / room) * 100;
  return { x: inside(middle[0], box.width, width), y: inside(middle[1], box.height, height) };
}

/** The fields on the changed pages, without those of a removed page. */
export function moveFields<T extends object>(
  fields: T[],
  { placed }: Pick<ApplyManifestResult, 'placed'>,
): T[] {
  return fields.flatMap((field) => {
    const { page } = field as { page?: unknown };
    if (!page) return [field];
    const target = placed[Number(page)];
    if (!target) return [];
    const spot = target.turned ? spotAfterTurn(field as unknown as Box, target) : {};
    return [{ ...field, ...spot, page: target.page }];
  });
}
