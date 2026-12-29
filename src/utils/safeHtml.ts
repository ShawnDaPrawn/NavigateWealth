import DOMPurify, { type Config } from 'dompurify';

/**
 * Cleans text that was written in an editor before a page draws it.
 *
 * DOMPurify takes out whatever could run. It keeps `style` and `class`, and
 * those are enough to lay a false button or sign-in form over the page around
 * the text: `position: fixed`, or the site's own `fixed inset-0`. So a text
 * keeps only the styles and classes that say how it reads.
 *
 * Use this and not DOMPurify itself (`safeHtml.test.ts` checks it), and change
 * nothing in the cleaned text as a string: parsing it again can bring back what
 * was taken out. `cleanHtmlBody` hands over the elements for that.
 */

const STYLES = new Set(
  [
    'color background background-color',
    'font font-family font-size font-style font-weight line-height letter-spacing',
    'text-align text-align-last text-decoration text-decoration-line text-indent text-transform',
    'vertical-align white-space word-break overflow-wrap direction',
    'margin margin-top margin-right margin-bottom margin-left',
    'padding padding-top padding-right padding-bottom padding-left',
    'border border-top border-right border-bottom border-left border-color border-style border-width',
    'border-radius border-collapse border-spacing table-layout',
    'width min-width max-width height min-height max-height display',
    'list-style list-style-type list-style-position',
    'page-break-before page-break-after page-break-inside break-before break-after break-inside',
  ].flatMap((line) => line.split(' ')),
);

/** The classes that our own editors write, and nothing else of the site's style sheet. */
const CLASSES =
  /^(?:(?:editor|article|legal|preview|ql|language)-[\w-]+|(?:hover:)?(?:text|bg|border|font|rounded|shadow)-[\w-]+|[mp][xytrbl]?-(?:\d+|auto)|max-w-full|underline|cursor-pointer|variable-tag)$/;

function keepsItsPlace(rule: string): boolean {
  const colon = rule.indexOf(':');
  const property = rule.slice(0, colon).trim().toLowerCase();
  if (colon < 1 || !STYLES.has(property)) return false;
  const value = rule.slice(colon + 1).replace(/\b(?:rgb|hsl)a?\([\d\s.,%/]*\)/gi, '');
  // `url()` calls another address as soon as the text is opened, and a
  // backslash can spell one. A negative margin draws over what stands before.
  if (/[\\(@]/.test(value)) return false;
  return !(property.startsWith('margin') && /(?:^|\s)-/.test(value));
}

/** The value without the parts that may not stay, or as it was when all of them may. */
function without(value: string, between: string, mayStay: (part: string) => boolean): string {
  const parts = value
    .split(between.trim() || /\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const kept = parts.filter(mayStay);
  return kept.length === parts.length ? value : kept.join(between);
}

let purifier: typeof DOMPurify | null = null;
/** Our own copy: a hook on the shared one would change every other user of it. */
function purify(): typeof DOMPurify {
  if (purifier) return purifier;
  purifier = DOMPurify(window);
  purifier.addHook('uponSanitizeAttribute', (_element, attribute) => {
    const { attrName, attrValue } = attribute;
    if (attrName === 'style') attribute.attrValue = without(attrValue, '; ', keepsItsPlace);
    else if (attrName === 'class') {
      attribute.attrValue = without(attrValue, ' ', (name) => CLASSES.test(name));
    } else return;
    if (!attribute.attrValue) attribute.keepAttr = false;
  });
  return purifier;
}

/** A `<style>` restyles the whole page, and a form asks for answers in its name. */
const NEVER = ['style', 'form', 'input', 'button', 'select', 'textarea', 'dialog'];

const settings = (config: Config): Config => ({
  ...(config.ALLOWED_TAGS ? {} : { USE_PROFILES: { html: true } }),
  ...config,
  FORBID_TAGS: NEVER,
});

export function cleanHtml(html: string, config: Config = {}): string {
  return purify().sanitize(html, { ...settings(config), RETURN_DOM: false }) as string;
}

/** The cleaned text as elements, for a caller that has more to change before it is drawn. */
export function cleanHtmlBody(html: string, config: Config = {}): HTMLElement {
  return purify().sanitize(html, { ...settings(config), RETURN_DOM: true }) as HTMLElement;
}
