/**
 * The firm's blank letterhead, in two versions, and the words on it. The PDF
 * (BlankLetterhead.tsx) and the Word file (letterheadDocx.ts) both read them
 * from here, so the two never drift apart.
 *
 * - Everyday: for day-to-day letters. The logo and how to reach us at the top;
 *   along the bottom, the registered name, licence and registration, as a form
 *   carries them (FormLetterhead).
 * - Legal: for formal and legal letters. The letterhead letters composed here
 *   print on (LetterheadBlock, LetterFooter): the registered name and full
 *   address at the top, lines for the date and both references, and the
 *   firm's full particulars along the bottom of every page.
 *
 * Every fact comes from COMPANY (GUIDELINES §23.2) or is the letter's own
 * existing wording; nothing here is new regulated wording (§23.1).
 */
import { COMPANY } from '../../../../../config/companyFacts';

export type LetterheadVersion = 'everyday' | 'legal';

export const LETTERHEAD_VERSIONS: ReadonlyArray<{
  value: LetterheadVersion;
  label: string;
  /** What it is for, in a sentence, under the choice. */
  use: string;
}> = [
  {
    value: 'everyday',
    label: 'Everyday',
    use: 'For day-to-day letters: the logo and how to reach us at the top, and the firm’s registered name and licence along the bottom.',
  },
  {
    value: 'legal',
    label: 'Legal',
    use: 'For formal and legal letters: the registered name and full address at the top, lines for the date and references, and the firm’s full particulars along the bottom of every page. Letters composed here print on it.',
  },
];

/** The version an address names; anything else is the everyday one. */
export const letterheadVersion = (value: string | null): LetterheadVersion =>
  value === 'legal' ? 'legal' : 'everyday';

/** Everyday: how to reach us, beside the logo. */
export const EVERYDAY_CONTACT: readonly string[] = [
  COMPANY.phone.display,
  COMPANY.email,
  `${COMPANY.address.park}, ${COMPANY.address.city}`,
];

/** Everyday: the registered name, licence and registration, then the address. */
export const EVERYDAY_FOOTER: readonly string[] = [
  `${COMPANY.legalName} t/a ${COMPANY.tradingName} · Authorised Financial Services Provider · FSP ${COMPANY.fspNumber} · Reg. ${COMPANY.registrationNumber}`,
  COMPANY.addressOneLine,
];

/** Legal: the lines under the letterhead, each to be filled in. */
export const LEGAL_REFERENCES: readonly string[] = ['Date', 'Our ref', 'Your ref'];

/** The Word file a version downloads as, without its extension. */
export const letterheadFileName = (version: LetterheadVersion) =>
  `Navigate Wealth letterhead (${version})`;

/** The PDF's title: the print window puts "Navigate Wealth - " before it. */
export const letterheadPdfTitle = (version: LetterheadVersion) => `Letterhead (${version})`;
