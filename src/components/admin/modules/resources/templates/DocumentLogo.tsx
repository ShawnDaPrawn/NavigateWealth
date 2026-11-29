import { DOCUMENT_LOGO_SRC, documentLogoUrl } from './formDocument';

/**
 * The Navigate Wealth logo on a printed form or letter. The height is set
 * inline so the page keeps its layout before the image has loaded, and in the
 * builder canvas, which does not carry the document stylesheet.
 */
export function DocumentLogo({ heightMm }: { heightMm: number }) {
  return (
    <img
      className="nw-doc-logo"
      src={documentLogoUrl()}
      data-logo={DOCUMENT_LOGO_SRC}
      alt="Navigate Wealth"
      style={{ display: 'block', height: `${heightMm}mm`, width: 'auto', maxWidth: 'none' }}
    />
  );
}
