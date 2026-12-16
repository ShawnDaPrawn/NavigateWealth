/**
 * A client's policy register (`policies:client:<id>`) as one flat list.
 *
 * The register is stored in more than one shape: a flat array, an object
 * with a `policies` or `value` array, or an object keyed by category whose
 * values are arrays. Every reader that looks a policy up must unwrap all of
 * them, or a client whose register has an older shape sees a policy in the
 * portal that a route then cannot find.
 */
export function policyRegisterList<T = Record<string, unknown>>(register: unknown): T[] {
  if (Array.isArray(register)) return register as T[];
  if (!register || typeof register !== 'object') return [];
  const wrapped = register as Record<string, unknown>;
  if (Array.isArray(wrapped.policies)) return wrapped.policies as T[];
  if (Array.isArray(wrapped.value)) return wrapped.value as T[];
  const values = Object.values(wrapped);
  return values.length > 0 && values.every(Array.isArray) ? (values.flat() as T[]) : [];
}
