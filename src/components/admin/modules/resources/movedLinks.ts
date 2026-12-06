/**
 * Where an old Resources link now lives, or null when it still belongs here.
 * `?resourcesTab=legal-docs`, `?legalDoc=` and `?legalView=` open Compliance's
 * Legal tab; `?build=` and `?resourcesTab=forms` open its Form builder. The
 * page parameters are carried over so the same document or form opens.
 */
export function movedResourcesLink(params: URLSearchParams): string | null {
  const tab = params.get('resourcesTab');
  const legal = tab === 'legal-docs' || params.has('legalDoc') || params.has('legalView');
  const forms = tab === 'forms' || params.has('build');
  if (!legal && !forms) return null;
  const next = new URLSearchParams({ module: 'compliance', tab: legal ? 'legal' : 'forms' });
  for (const key of legal ? ['legalDoc', 'legalView'] : ['build']) {
    const value = params.get(key);
    if (value) next.set(key, value);
  }
  return '/admin?' + next.toString();
}
