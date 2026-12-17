import { moduleSearchParams } from '../../layout/moduleSearchParams';

/**
 * An address inside Product Management, for links that replace the query
 * string. `module` stays in it: the admin shell opens the dashboard when an
 * address has no module.
 */
export function productManagementAddress(
  entries: Record<string, string | null | undefined>,
): URLSearchParams {
  const params = moduleSearchParams('product-management');
  for (const [key, value] of Object.entries(entries)) {
    if (value) params.set(key, value);
  }
  return params;
}
