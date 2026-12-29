import { decodeEntities } from '../formatting/htmlEntities.ts';
import { IN_TEXT_AGAIN, NOT_IN_TEXT } from './emailLayout.ts';

const UNSEEN = [
  new RegExp(`${NOT_IN_TEXT}[\\s\\S]*?${IN_TEXT_AGAIN}`, 'g'),
  /<!--[\s\S]*?-->/g,
  /<(head|style|script)\b[\s\S]*?<\/\1>/gi,
  // The line for the inbox, with its filler of invisible signs.
  /<(div|span|p)\b[^>]*display:\s*none[^>]*>[\s\S]*?<\/\1>/gi,
];

const LINK = /<a\b[^>]*?\bhref=(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi;
const LIST_TAG = /<(\/?)(ol|ul|li)\b[^>]*>/gi;
const PARAGRAPH_END = /<\/(?:p|h[1-6]|blockquote|table)>/gi;
const LINE_END = /<br\b[^>]*>|<\/(?:div|tr)>/gi;

const asSaid = (address: string) =>
  address
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(?:www\.)?/, '')
    .replace(/\/$/, '');

/** A link loses its address with its tag, so the address follows its words. */
function withAddress(_link: string, _quote: string, href: string, label: string): string {
  if (!/^\s*https?:/i.test(href)) return label;
  const words = decodeEntities(label.replace(/<[^>]+>/g, ' ')).trim();
  if (!words) return '';
  if (asSaid(words) === asSaid(decodeEntities(href))) return label;
  return `${label.replace(/(?:&nbsp;|\s)*(?:&rarr;|→)\s*$/, '')}: ${href.trim()}`;
}

function withListMarks(html: string): string {
  const lists: { numbered: boolean; entries: number }[] = [];
  return html.replace(LIST_TAG, (_tag, closing: string, name: string) => {
    const tag = name.toLowerCase();
    if (closing) {
      if (tag !== 'li') lists.pop();
      return lists.length ? '' : '\n\n';
    }
    if (tag !== 'li') {
      lists.push({ numbered: tag === 'ol', entries: 0 });
      return '';
    }
    const list = lists.at(-1);
    if (!list?.numbered) return '\n- ';
    list.entries += 1;
    return `\n${list.entries}. `;
  });
}

/**
 * The words of an email's HTML, for its plain-text part and the history of what
 * was sent.
 */
export function emailText(html: string): string {
  const seen = UNSEEN.reduce((rest, unseen) => rest.replace(unseen, ''), html);
  // A line break in the source says nothing: only the tags do.
  const marked = withListMarks(seen.replace(/\s+/g, ' ').replace(LINK, withAddress))
    .replace(PARAGRAPH_END, '\n\n')
    .replace(LINE_END, '\n')
    .replace(/<\/t[dh]>/gi, ' ')
    .replace(/<[^>]+>/g, '');
  return decodeEntities(marked)
    .replace(/\u00ad|\u034f|\u200b|\u200c|\ufeff/g, '')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
