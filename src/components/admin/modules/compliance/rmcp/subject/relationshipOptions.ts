/** The choices offered when recording a relationship or its end. */
export const PAYMENT_OPTIONS = [
  'Monthly debit order from own account',
  'Lump sums from own account',
  'Lump sums from business account',
  'Paid by employer',
  'Paid by someone else',
] as const;
export const VALUE_OPTIONS = [
  'Under R250 000',
  'R250 000 to R1 million',
  'R1 million to R5 million',
  'Over R5 million',
] as const;
export const END_REASONS = [
  'Could not verify identity',
  'Would not explain source of funds',
  'Would not provide documents',
  'Gave false information',
  'Other',
] as const;
