import { cleanHtmlBody } from './safeHtml';

const BLOCKS = 'p,h1,h2,h3,h4,h5,h6,blockquote,ul,ol,table,pre';
const LINES = 'li,tr,div';

/**
 * The words of a formatted text, for the clipboard: a blank line between
 * paragraphs, a line for each list entry. Taking the tags out as a string runs
 * the last word of a paragraph into the first of the next.
 */
export function htmlToText(html: string): string {
  const body = cleanHtmlBody(html);
  body.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  body.querySelectorAll(LINES).forEach((line) => line.append('\n'));
  body.querySelectorAll(BLOCKS).forEach((block) => block.append('\n\n'));
  return (body.textContent ?? '')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
