import { cleanHtmlBody } from './safeHtml';

/** A paragraph that opens with one of these is drawn as a box of that kind. */
const CALLOUTS = [
  ['Key Takeaway:', 'takeaway'],
  ['Important:', 'important'],
  ['Note:', 'note'],
  ['Tip:', 'tip'],
  ['Risk Warning:', 'warning'],
  ["Adviser's Note:", 'note'],
];

/**
 * An article's text, cleaned and dressed for reading: a drop cap on its first
 * full paragraph, boxes for its takeaways and notes, and pull quotes. `look` is
 * the prefix of the classes, `article` on the public page and `preview` in the
 * admin. It hands over elements, so nothing is parsed again after the cleaning.
 */
export function articleElements(html: string, look: 'article' | 'preview'): HTMLElement {
  const body = cleanHtmlBody(html);
  const paragraphs = Array.from(body.querySelectorAll('p'));
  const textOf = (p: Element) => p.textContent?.trim() || '';

  paragraphs
    .find((p) => textOf(p).length > 40 && !p.querySelector('img') && !p.closest('blockquote'))
    ?.classList.add(`${look}-drop-cap`);

  for (const p of paragraphs) {
    const kind = CALLOUTS.find(([opening]) => textOf(p).startsWith(opening))?.[1];
    if (!kind) continue;
    const box = document.createElement('div');
    box.className = `${look}-callout ${look}-callout-${kind}`;
    box.append(...Array.from(p.childNodes));
    p.replaceWith(box);
  }

  body.querySelectorAll('blockquote').forEach((quote) => {
    quote.classList.add(`${look}-pull-quote`);
  });
  return body;
}
