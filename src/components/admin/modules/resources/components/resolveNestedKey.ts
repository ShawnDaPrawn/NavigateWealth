/**
 * What form data holds under a name: under the whole name, or level by level.
 * @example resolveNestedKey(obj, 'client.firstName') => obj.client.firstName
 * @example resolveNestedKey(obj, '{{personalInformation.idNumber}}') => obj.personalInformation.idNumber
 */
export const resolveNestedKey = (obj: Record<string, unknown>, path: string): unknown => {
  if (!path) return undefined;

  // Strip template syntax if present: {{ key }} -> key
  const cleanPath = path
    .replace(/^\{\{\s*/, '')
    .replace(/\s*\}\}$/, '')
    .trim();

  // First try direct access (flat key)
  if (obj[cleanPath] !== undefined) {
    return obj[cleanPath];
  }

  // Then try nested path
  const keys = cleanPath.split('.');
  let current: unknown = obj;

  for (const key of keys) {
    if (current === null || current === undefined) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[key];
  }

  return current;
};
