/** Where one of these begins or ends, a word ends too. */
const BLOCKS =
  /<\/?(?:p|div|br|hr|h[1-6]|ul|ol|li|blockquote|pre|figure|figcaption|table|tr|td|th)\b[^>]*>/gi;

const SIGNS: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': ' ',
};

/** What an article says, without its markup. */
export function articleText(html: string): string {
  return html
    .replace(BLOCKS, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (sign) => SIGNS[sign])
    .replace(/\s+/g, ' ')
    .trim();
}

export function countWords(html: string): number {
  const text = articleText(html);
  return text ? text.split(' ').length : 0;
}

/** Whole minutes at 200 words a minute, one at least. */
export function readingMinutes(html: string): number {
  return Math.max(1, Math.ceil(countWords(html) / 200));
}
