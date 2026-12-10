/**
 * What counts as a change to a client profile.
 *
 * The editor asks "save before leaving?" when the profile on screen differs
 * from the one last loaded or saved. Two profiles are compared by this
 * snapshot, so it decides what the adviser is asked about. It ignores every
 * difference they could not have meant:
 *
 *  - key order;
 *  - an empty value against a missing one ('' / null / undefined / [] / {}):
 *    typing into a field that was never stored and clearing it again leaves
 *    '' where there was nothing;
 *  - a number against the same number as text: inputs hand back '180' for a
 *    stored 180.
 *
 * Anything else is a change, including a trailing space and the order of a
 * list.
 */

const EMPTY = Symbol('empty');

function canonical(value: unknown): unknown {
  if (value === null || value === undefined || value === '') return EMPTY;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : EMPTY;
  if (Array.isArray(value)) {
    if (value.length === 0) return EMPTY;
    // Positions matter in a list, so an empty item keeps its place.
    return value.map((item) => {
      const c = canonical(item);
      return c === EMPTY ? null : c;
    });
  }
  if (typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      const c = canonical(source[key]);
      if (c !== EMPTY) out[key] = c;
    }
    return Object.keys(out).length === 0 ? EMPTY : out;
  }
  return value;
}

/** A string that is equal for two profiles exactly when nothing was changed. */
export function createProfileSnapshot(data: unknown): string {
  const c = canonical(data);
  return c === EMPTY ? '' : JSON.stringify(c);
}
