/**
 * A printed page's colours belong to the page. On screen the admin theme sets
 * `--muted`, `--text` and `--border` on the document for its own components
 * (`--muted` is a background there, near white), which beat the PDF's `:root`
 * values: a letter's tagline, its licence line and the letterhead's reference
 * labels drew almost invisible in the preview, while printing them was fine.
 * Each page sets the PDF's own values on itself, so the theme cannot reach in.
 */
import { describe, it, expect } from 'vitest';
import { LETTER_CSS } from '../LetterheadPdfLayout';
import { FORM_DOC_CSS } from '../formDocument';

/** The declarations of the first rule for exactly this selector. */
const rule = (css: string, selector: string) => {
  const at = css.search(new RegExp(`(^|[\\s}])${selector.replace('.', '\\.')}\\s*\\{`));
  if (at < 0) return '';
  const open = css.indexOf('{', at);
  return css.slice(open + 1, css.indexOf('}', open));
};

describe.each([
  ['a letter page', LETTER_CSS, '.letter-page'],
  ['a form page', FORM_DOC_CSS, '.nw-form-page'],
])('%s', (_name, css, selector) => {
  it('sets the PDF’s own text, muted and border colours on itself', () => {
    const own = rule(css, selector);
    expect(own).toMatch(/--text:\s*#111827;/);
    expect(own).toMatch(/--muted:\s*#6b7280;/);
    expect(own).toMatch(/--border:\s*#e5e7eb;/);
  });
});
