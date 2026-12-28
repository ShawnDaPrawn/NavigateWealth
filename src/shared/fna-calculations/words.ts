/**
 * The analyses' stored answers in words, for every page that shows them: the
 * adviser's form and report, and the client's own page.
 */

export const ESTATE_MARITAL_STATUS_LABELS = {
  single: 'Single',
  married_cop: 'Married in community of property',
  married_anc: 'Married out of community (ANC)',
  married_customary: 'Customary marriage',
  divorced: 'Divorced',
  widowed: 'Widowed',
} as const;

/** Codes that are no words even without their lines. */
const ABBREVIATED: Record<string, string> = {
  ...ESTATE_MARITAL_STATUS_LABELS,
  ra: 'Retirement annuity',
  cc_membership: 'Membership of a close corporation',
};

/** "primary_residence" → "Primary residence", "wealth-creation" → "Wealth creation". */
export function codeInWords(code: string): string {
  const words = ABBREVIATED[code] ?? code.replace(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** What is stored of several codes, in one line: "Property - Primary residence". */
export function codesInWords(...codes: unknown[]): string {
  return codes
    .filter((code): code is string => typeof code === 'string' && code !== '')
    .map(codeInWords)
    .join(' - ');
}
