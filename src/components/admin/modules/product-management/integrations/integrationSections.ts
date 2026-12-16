/** The five sections of an integration page, as they appear in the address (?section=). */
export const INTEGRATION_SECTIONS = ['review', 'portfolio', 'setup', 'mapping', 'portal'] as const;
export type IntegrationSection = (typeof INTEGRATION_SECTIONS)[number];

export const INTEGRATION_SECTION_LABELS: Record<IntegrationSection, string> = {
  review: 'Review',
  portfolio: 'Portfolio',
  setup: 'Provider setup',
  mapping: 'Mapping configuration',
  portal: 'Portal automation',
};

/**
 * The product an integration page opens on: the one a link asked for
 * (`?category=`, a provider page's "Policy book") when the provider offers
 * it, else the provider's first.
 */
export function openingCategory(options: string[], asked: string | null): string {
  return asked && options.includes(asked) ? asked : (options[0] ?? '');
}
