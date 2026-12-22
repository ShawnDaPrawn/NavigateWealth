/**
 * The text dialog's per-format words and keyboard, and the SA ID grouping it
 * shows while the signer types. Moved verbatim out of TextInputDialog.tsx so
 * the Navigator redesign's text dialog (src/site/sections/ESignDialogs.tsx)
 * uses the same ones.
 */

/** The SA ID as the signer types it, grouped for reading. */
export function maskSaId(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 13);
  if (digits.length <= 6) return digits;
  if (digits.length <= 10) return `${digits.slice(0, 6)} ${digits.slice(6)}`;
  return `${digits.slice(0, 6)} ${digits.slice(6, 10)} ${digits.slice(10)}`;
}

export const titleByFormat: Record<string, string> = {
  sa_id: 'Enter SA ID number',
  number: 'Enter a number',
  email: 'Enter your email address',
  phone: 'Enter your phone number',
  sa_mobile: 'Enter your mobile number',
  sa_postal_code: 'Enter your postal code',
  custom_regex: 'Enter required value',
  free_text: 'Enter text',
};
export const placeholderByFormat: Record<string, string> = {
  sa_id: '000000 0000 0 00',
  number: '0',
  email: 'name@example.com',
  phone: '+27 82 123 4567',
  sa_mobile: '082 123 4567',
  sa_postal_code: '0000',
  custom_regex: 'Enter value...',
  free_text: 'Enter text...',
};
export const inputModeByFormat: Record<string, 'text' | 'numeric' | 'email' | 'tel'> = {
  sa_id: 'numeric',
  number: 'numeric',
  email: 'email',
  phone: 'tel',
  sa_mobile: 'tel',
  sa_postal_code: 'numeric',
  custom_regex: 'text',
  free_text: 'text',
};

/**
 * The keyboard a phone shows for each format, and what the browser may fill
 * in. The field sheet uses these; `type` is what the browser checks against,
 * so a number stays `text` (a `number` input drops leading zeros).
 */
export function keyboardFor(format: string): {
  type: 'text' | 'email' | 'tel';
  inputMode: 'text' | 'numeric' | 'decimal' | 'email' | 'tel';
  autoComplete: string;
} {
  switch (format) {
    case 'email':
      return { type: 'email', inputMode: 'email', autoComplete: 'email' };
    case 'phone':
    case 'sa_mobile':
      return { type: 'tel', inputMode: 'tel', autoComplete: 'tel' };
    case 'sa_postal_code':
      return { type: 'text', inputMode: 'numeric', autoComplete: 'postal-code' };
    case 'number':
      return { type: 'text', inputMode: 'decimal', autoComplete: 'off' };
    case 'sa_id':
      return { type: 'text', inputMode: 'numeric', autoComplete: 'off' };
    default:
      return { type: 'text', inputMode: 'text', autoComplete: 'on' };
  }
}
