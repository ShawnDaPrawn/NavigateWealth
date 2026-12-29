/**
 * What the policy form offers for a product category: the providers that sell
 * it, and its fields.
 */
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { api } from '../../../utils/api';
import { DEFAULT_SCHEMAS } from './default-schemas';
import type { Provider, ProductField } from './policyFormModel';

/** Subcategories that may have no default fields yet, so their absence is no fault. */
const WITHOUT_DEFAULTS = [
  'retirement_pre',
  'retirement_post',
  'retirement_post_fixed',
  'investments_voluntary',
  'investments_guaranteed',
  'employee_benefits_risk',
  'employee_benefits_retirement',
];

/**
 * Whether a provider sells the category. The two Employee Benefits products
 * also take a provider linked to Employee Benefits in general. Retirement and
 * Investments are only headings: providers carry their subcategories directly.
 */
function sells(provider: Provider, categoryId: string): boolean {
  if (provider.categoryIds.includes(categoryId)) return true;
  return (
    ['employee_benefits_risk', 'employee_benefits_retirement'].includes(categoryId) &&
    provider.categoryIds.includes('employee_benefits')
  );
}

async function loadProviders(categoryId: string): Promise<Provider[]> {
  const data = await api.get<{
    providers?: Array<{
      id: string;
      name: string;
      description?: string;
      category_ids?: string[];
      categoryIds?: string[];
      logo_url?: string;
      logoUrl?: string;
    }>;
  }>('/product-management/providers');

  // Records from before the naming convention still carry the camelCase names.
  return (data.providers || [])
    .map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description || '',
      categoryIds: p.category_ids || p.categoryIds || [],
      logoUrl: p.logo_url || p.logoUrl,
    }))
    .filter((p) => sells(p, categoryId));
}

/** The fields arrive as a list, or wrapped in an object. */
async function loadFields(categoryId: string): Promise<ProductField[]> {
  const raw = await api.get<ProductField[] | { fields?: ProductField[] } | null>(
    `/integrations/schemas?categoryId=${categoryId}`,
  );
  return (Array.isArray(raw) ? raw : raw?.fields) ?? [];
}

export function usePolicyFormOptions(categoryId: string, active: boolean) {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [tableStructure, setTableStructure] = useState<ProductField[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!active || !categoryId) {
      setIsLoading(false);
      return;
    }
    // Opening a stored policy asks for its heading's options first and for its
    // own product's right after. An answer counts only while its category is
    // the one shown: the slower of the two used to fill the form.
    let wanted = true;
    setIsLoading(true);
    setProviders([]);
    setTableStructure([]);
    const forProviders = loadProviders(categoryId).then(
      (list) => {
        if (wanted) setProviders(list);
      },
      (err) => {
        console.error('Error loading providers:', err);
        if (wanted) toast.error('Failed to load providers');
      },
    );
    const forFields = loadFields(categoryId).then(
      (fields) => {
        if (wanted) setTableStructure(fields);
      },
      (err) => {
        console.warn('Error loading table structure, using fallback:', err);
        if (!wanted) return;
        const defaults = DEFAULT_SCHEMAS[categoryId]?.fields;
        setTableStructure(defaults ?? []);
        if (!defaults && !WITHOUT_DEFAULTS.includes(categoryId)) {
          toast.error('Failed to load product structure');
        }
      },
    );
    void Promise.all([forProviders, forFields]).then(() => {
      if (wanted) setIsLoading(false);
    });
    return () => {
      wanted = false;
    };
  }, [categoryId, active]);

  return { providers, tableStructure, isLoading };
}
