/**
 * The logo as bytes or a data URL, for PDFs drawn in the browser (jsPDF,
 * pdf-lib), which cannot fetch a file themselves.
 *
 * Reads the PNG the build writes beside the SVG (240px high, sharp at the
 * 4–10mm documents print it). Resolves to null when the file cannot be read in
 * time, so a document always downloads: the caller then sets the name in type.
 */
import { BRAND_LOGO, brandAssetUrl } from './brandLogo';

export type BrandLogoTone = 'light' | 'dark';

const TIMEOUT_MS = 4000;

/** The PNG's bytes and pixel size, or null. */
export async function loadBrandLogoPng(
  tone: BrandLogoTone,
): Promise<{ bytes: Uint8Array; aspect: number } | null> {
  if (typeof fetch !== 'function') return null;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(brandAssetUrl(BRAND_LOGO.png[tone]), {
      signal: controller?.signal,
    });
    if (!response.ok) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    // A PNG starts with its 8-byte signature, then the IHDR chunk.
    const isPng = bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50;
    return isPng ? { bytes, aspect: BRAND_LOGO.aspect } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The PNG as a `data:image/png;base64,` URL, or null. */
export async function loadBrandLogoDataUrl(tone: BrandLogoTone): Promise<string | null> {
  const png = await loadBrandLogoPng(tone);
  if (!png) return null;
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < png.bytes.length; i += chunk) {
    binary += String.fromCharCode(...png.bytes.subarray(i, i + chunk));
  }
  return `data:image/png;base64,${btoa(binary)}`;
}
