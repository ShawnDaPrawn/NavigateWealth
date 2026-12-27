import { SENSITIVE_KEYS } from './shared-logger-types.ts';
import { isValidSAIdNumber } from './shared-validation-utils.ts';

/** `idNumber`, `id_number` and `ID Number` are one key. */
const plainKey = (key: string) => key.toLowerCase().replace(/[^a-z0-9]/g, '');
const HIDDEN_KEYS = SENSITIVE_KEYS.map(plainKey);

/**
 * Hides what identifies a person in a finished log line: email addresses,
 * phone numbers, South African identity numbers, the name a person gave an
 * uploaded file, the words the JSON parser quotes from a text it could not read,
 * and the token in a signer's link.
 *
 * A name in running text has no shape to look for, so the call that writes the
 * line must leave it out.
 */
export function hidePersonalDetails(line: string): string {
  return (
    line
      // Bounded, so a long line without an address stays quick to read. The
      // letters at the end keep `hono@4.6.1` in a stack trace.
      .replace(/[\w.!#$%&'*+/=?^`{|}~-]{1,64}@(?:[\w-]{1,63}\.){1,8}[a-z]{2,24}\b/gi, '[email]')
      // Stored files are <milliseconds or id>_<the sender's own file name>.
      .replace(
        /(\d{13}|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})([_-])[\w.-]{0,200}\.\w{2,5}\b/gi,
        '$1$2[file]',
      )
      .replace(/(sign-by-token|signer\/download)\/[^\s"/?]+/g, '$1/[link]')
      // Unexpected token 'J', "Jane Doe p"... is not valid JSON
      .replace(/(Unexpected token '[^]{1,6}?', )[^]{1,160}?(?= is not valid JSON)/g, '$1[text]')
      // The check digit tells an identity number from a time in milliseconds.
      .replace(/(?<!\d)\d{6} ?\d{4} ?\d{3}(?!\d)/g, (digits) =>
        isValidSAIdNumber(digits.replaceAll(' ', '')) ? '[id number]' : digits,
      )
      .replace(/(?<![\w+.-])\+\d[\d ()-]{7,16}\d(?!\d)/g, '[phone]')
      .replace(/(?<![\w+.-])(?:27|0)[ -]?\(?\d{2}\)?[ -]?\d{3}[ -]?\d{4}(?![\w-])/g, '[phone]')
  );
}

/**
 * Deeply sanitizes an object by redacting sensitive keys.
 * Handles circular references by breaking them.
 */
export function sanitizeLogData(data: unknown, seen = new WeakSet()): unknown {
  if (data === null || data === undefined) return data;

  if (typeof data !== 'object') return data;

  if (data instanceof Date) return data.toISOString();
  if (data instanceof Error) {
    return {
      name: data.name,
      message: data.message,
      stack: data.stack,
      // @ts-expect-error — `code` is not in the standard Error type but is set at runtime
      code: data.code,
    };
  }

  if (seen.has(data)) return '[Circular]';
  seen.add(data);

  if (Array.isArray(data)) {
    return data.map((item) => sanitizeLogData(item, seen));
  }

  const sanitized: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(data)) {
    const plain = plainKey(key);
    if (HIDDEN_KEYS.some((hidden) => plain.includes(hidden))) {
      sanitized[key] = '[REDACTED]';
    } else {
      sanitized[key] = sanitizeLogData(value, seen);
    }
  }

  return sanitized;
}

/**
 * Extract error message from unknown catch value.
 * Canonical utility for consistent error message extraction across all route handlers.
 */
export function getErrMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
