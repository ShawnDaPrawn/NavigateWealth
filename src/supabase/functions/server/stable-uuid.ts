import { sha256Hex } from './sha256.ts';

/** The same words always give the same ID, in the shape of any other record's. */
export async function stableUuid(words: string): Promise<string> {
  const hex = await sha256Hex(words);
  const variant = ((parseInt(hex[16], 16) & 3) | 8).toString(16);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    '5' + hex.slice(13, 16),
    variant + hex.slice(17, 20),
    hex.slice(20, 32),
  ].join('-');
}
