/**
 * The answers typed on a form's page that say something: text typed, an
 * option chosen, a box ticked, a row added. A box ticked and then cleared, or
 * a signature prompt cancelled, is not an answer. The page counts these, and
 * prints the form as answered only when there is one.
 */
export function givenAnswers(responses: Record<string, unknown>): [string, unknown][] {
  return Object.entries(responses).filter(([, value]) => {
    if (typeof value === 'string') return value.trim() !== '';
    if (typeof value === 'number') return Number.isFinite(value);
    if (typeof value === 'boolean') return value;
    if (Array.isArray(value)) return value.length > 0;
    return false;
  });
}
