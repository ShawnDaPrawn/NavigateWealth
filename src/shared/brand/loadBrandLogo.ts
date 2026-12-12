/**
 * The logo as bytes or a data URL, for PDFs drawn in the browser (jsPDF,
 * pdf-lib, docx), which cannot read a file themselves.
 *
 * Loads the PNG the build writes beside the SVG (240px high, sharp at the
 * 4–10mm documents print it) as an image and reads it back through a canvas,
 * so it takes the same path as any other image on the page. Resolves to null
 * when the image cannot be read in time, so a document always downloads: the
 * caller then sets the name in type.
 */
import { BRAND_LOGO, brandAssetUrl } from './brandLogo';

export type BrandLogoTone = 'light' | 'dark';

const TIMEOUT_MS = 4000;

/** The PNG as a `data:image/png;base64,` URL, or null. */
export function loadBrandLogoDataUrl(tone: BrandLogoTone): Promise<string | null> {
  return new Promise((resolve) => {
    if (typeof Image !== 'function' || typeof document === 'undefined') {
      resolve(null);
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = (value: string | null) => {
      if (timer !== undefined) clearTimeout(timer);
      resolve(value);
    };
    try {
      // Without a 2D canvas (a test DOM, say) the image could never be read
      // back, so do not wait for it.
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      if (!context) return done(null);
      const image = new Image();
      image.crossOrigin = 'anonymous';
      timer = setTimeout(() => done(null), TIMEOUT_MS);
      image.onerror = () => done(null);
      image.onload = () => {
        try {
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          if (!canvas.width || !canvas.height) return done(null);
          context.drawImage(image, 0, 0);
          const url = canvas.toDataURL('image/png');
          done(url.startsWith('data:image/png;base64,') ? url : null);
        } catch {
          done(null);
        }
      };
      image.src = brandAssetUrl(BRAND_LOGO.png[tone]);
    } catch {
      done(null);
    }
  });
}

/** The PNG's bytes, with the logo's aspect, or null. */
export async function loadBrandLogoPng(
  tone: BrandLogoTone,
): Promise<{ bytes: Uint8Array; aspect: number } | null> {
  const url = await loadBrandLogoDataUrl(tone);
  if (!url) return null;
  try {
    const binary = atob(url.slice(url.indexOf(',') + 1));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return { bytes, aspect: BRAND_LOGO.aspect };
  } catch {
    return null;
  }
}
