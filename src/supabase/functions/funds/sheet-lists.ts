/**
 * Pages on which a manager lists its current fact sheets.
 *
 * Some managers publish each month's sheet at a new address: the month is in
 * the file's name, or the site gives every upload a new code. The old address
 * keeps serving the old sheet. Their list page always links the newest, and a
 * file's name is the same from month to month once its date is taken out
 * (`sheetKey`), so the new address is found without opening a sheet and
 * without a model.
 *
 * To add a manager: its file host, and the public pages that list the files.
 */
import { DATE_IN_LINK } from './dated-link.ts';

export interface SheetList {
  /** The start of the addresses this list covers. */
  files: string;
  pages: readonly string[];
}

const CAMISSA_FUNDS = [
  'balanced-fund',
  'equity-alpha-fund',
  'islamic-balanced-fund',
  'islamic-equity-fund',
  'islamic-high-yield-fund',
  'stable-fund',
];

export const SHEET_LISTS: readonly SheetList[] = [
  {
    files: 'https://www.allangray.co.za/globalassets/documents-repository/fund/factsheet/',
    pages: ['https://www.allangray.co.za/what-we-offer/unit-trusts/'],
  },
  {
    files: 'https://www.prescient.co.za/media/',
    pages: [
      'https://www.prescient.co.za/funds/other-funds/',
      'https://www.prescient.co.za/news-and-resources/minimum-disclosure-documents/',
      'https://www.prescient.co.za/funds/multi-asset-funds/prescient-defensive-fund/',
      'https://www.prescient.co.za/funds/income/prescient-global-income-provider-feeder-fund/',
    ],
  },
  {
    files: 'https://www.mandg.co.za/media/',
    pages: ['https://www.mandg.co.za/all-funds'],
  },
  {
    // Camissa's files; the code is its site's own folder on the shared host.
    files: 'https://cdn.prod.website-files.com/698c6b32d34c028d89b0efbc/',
    pages: CAMISSA_FUNDS.map((fund) => `https://www.camissa-am.com/funds/${fund}`),
  },
];

export const listFor = (url: string): SheetList | undefined =>
  SHEET_LISTS.find((list) => url.startsWith(list.files));

const MONTH =
  '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
/** "30 november 2026", "nov 26", "november". */
const NAMED_MONTH = new RegExp(`\\b(?:\\d{1,2} )?${MONTH}(?: (?:20)?\\d\\d)?\\b`, 'g');
/** "30 11 2026", "2611" (2026-11), "20261130" and a year by itself. */
const NUMBERED_MONTH =
  /\b(?:\d{1,2} \d{1,2} 20\d\d|[23]\d(?:0[1-9]|1[0-2])|20\d\d(?:0[1-9]|1[0-2])(?:[0-3]\d)?|[0-3]\d(?:0[1-9]|1[0-2])20\d\d|20\d\d)\b/g;
/** The code Webflow puts before an uploaded file's name. */
const UPLOAD_CODE = /^[0-9a-f]{24}_/;

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** A file's name without its date, upload code and punctuation: the same from month to month. */
export function sheetKey(url: string): string {
  const file = decoded(url.split(/[?#]/)[0].split('/').pop() ?? '');
  return file
    .toLowerCase()
    .replace(/\.pdf$/, '')
    .replace(UPLOAD_CODE, '')
    .replace(DATE_IN_LINK, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(NAMED_MONTH, ' ')
    .replace(NUMBERED_MONTH, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const PDF_LINK = /["'(]([^"'()<>]*(?:\([^"'()<>]*\)[^"'()<>]*)*\.pdf(?:[?#][^"'<>]*?)?)["')]/gi;

/** The addresses of the PDFs a page links, as a browser would request them. */
export function pdfLinks(html: string, pageUrl: string): string[] {
  const text = html
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;|&#x27;|&apos;|\\u0027/gi, '%27')
    .replace(/&quot;/g, '"')
    .replace(/\\\//g, '/');
  const links = new Set<string>();
  for (const [, link] of text.matchAll(PDF_LINK)) {
    try {
      const address = new URL(link.trim(), pageUrl);
      address.hash = '';
      links.add(address.toString());
    } catch {
      // Not an address.
    }
  }
  return [...links];
}

/**
 * The address the list gives today for the sheet at `url`, or null when it
 * lists none, or more than one, under that name.
 */
export function listedLink(url: string, listed: readonly string[]): string | null {
  const key = sheetKey(url);
  if (!key) return null;
  // The same address can be written with different characters escaped.
  const same = new Map(
    listed.filter((link) => sheetKey(link) === key).map((link) => [decoded(link), link]),
  );
  if (same.size !== 1) return null;
  return same.has(decoded(url)) ? url : [...same.values()][0];
}
