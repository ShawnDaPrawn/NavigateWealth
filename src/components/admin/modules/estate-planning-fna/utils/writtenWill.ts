/**
 * The text of a will that the AI Will Builder wrote. Such a will is stored as
 * the text it came with, not as the answers the form stores, so it is shown and
 * printed as that text, and there is nothing in it for the form to open.
 * `null` for a will made of answers.
 */
export function writtenWill(data: unknown): string | null {
  const text = (data as { willText?: unknown } | null | undefined)?.willText;
  return typeof text === 'string' && text.trim() ? text : null;
}
