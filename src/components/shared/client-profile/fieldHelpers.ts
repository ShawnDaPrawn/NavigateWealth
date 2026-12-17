/** Non-component helpers for the shared profile sections (kept apart for fast refresh). */

export type Audience = 'client' | 'adviser';

/** Pick the client's wording ("you") or the adviser's ("the client"). */
export function says(audience: Audience, client: string, adviser: string): string {
  return audience === 'client' ? client : adviser;
}

/** A short random id for a new list row. */
export function newRowId(prefix: string): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${random}`;
}
