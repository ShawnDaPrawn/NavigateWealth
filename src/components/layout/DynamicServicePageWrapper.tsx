/**
 * DynamicServicePageWrapper
 * Fetches schema + policies from the integrations API, builds columns
 * dynamically, and delegates to ServicePageLayout.
 *
 * Supports multi-table layouts for categories with sub-categories
 * (e.g., retirement_pre/post, investments_voluntary/guaranteed).
 *
 * Guidelines refs: §4.2 (thin dispatcher), §5.1 (API boundary), §8.4 (AI builder)
 */

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '../auth/AuthContext';
import {
  ServicePageLayout,
  type Column,
  type ServicePageAction,
  type ServicePageInsight,
  type TableSection,
} from './ServicePageLayout';
import { PolicyDetailModal } from '../modals/PolicyDetailModal';
import { api } from '../../utils/api';
import { formatCurrency } from '../../utils/currencyFormatter';
import { BrandPageLoader } from '../ui/brand-loader';
import { DEFAULT_SCHEMAS } from '../admin/modules/product-management';
import { structuredFieldText } from '@/shared/policyFieldText';

/** Sub-category table definition for multi-table products */
export interface SubCategoryConfig {
  categoryId: string;
  title: string;
  subtitle?: string;
  emptyMessage?: string;
}

interface DynamicServicePageWrapperProps {
  /** Primary category ID used for API fetch (e.g. 'retirement_planning', 'investments') */
  categoryId: string;
  title: string;
  description: string;
  icon: React.ElementType;
  themeColor: 'purple' | 'blue' | 'green' | 'red' | 'orange' | 'indigo';
  quickActions: ServicePageAction[];
  insights: ServicePageInsight[];
  backPath?: string;
  topContent?: React.ReactNode;
  /**
   * Optional sub-category configuration for multi-table layout.
   * When provided, policies are split into separate tables by sub-categoryId,
   * each with its own schema.
   */
  subCategories?: SubCategoryConfig[];
}

interface SchemaField {
  id: string;
  name: string;
  type: string;
  [key: string]: unknown;
}

type PolicyRecord = Record<string, unknown> & {
  id?: string;
  categoryId?: string;
  providerName?: string;
  data?: Record<string, unknown>;
  archived?: boolean;
};

export function DynamicServicePageWrapper({
  categoryId,
  title,
  description,
  icon,
  themeColor,
  quickActions,
  insights,
  backPath,
  subCategories,
  topContent,
}: DynamicServicePageWrapperProps) {
  const { user } = useAuth();
  // Map of categoryId → schema fields
  const [schemas, setSchemas] = useState<Record<string, SchemaField[]>>({});
  const [policies, setPolicies] = useState<PolicyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPolicy, setSelectedPolicy] = useState<PolicyRecord | null>(null);
  const [showPolicyModal, setShowPolicyModal] = useState(false);

  // Determine which category IDs we need schemas for
  const allCategoryIds = useMemo(() => {
    if (subCategories && subCategories.length > 0) {
      return subCategories.map((sc) => sc.categoryId);
    }
    return [categoryId];
  }, [categoryId, subCategories]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      // 1. Fetch schemas for all relevant category IDs in parallel
      const schemaPromises = allCategoryIds.map(async (catId) => {
        let fields: SchemaField[] = [];
        try {
          // Goes through the shared API client so it carries the SESSION JWT.
          // It used to raw-fetch with `Bearer ${publicAnonKey}`; the server does
          // not accept the anon key as a user credential (the post-deploy smoke
          // asserts exactly that), so once `/integrations/schemas` gained
          // `requireAuth` this would have 401'd for signed-in users too — and
          // the fallback below would have silently served bundled defaults on
          // all seven service dashboards, with no error anywhere.
          const data = await api.get<{ fields?: SchemaField[] }>(
            `/integrations/schemas?categoryId=${catId}`,
          );
          if (data?.fields) fields = data.fields;
        } catch (e) {
          console.error(`Error fetching schema for ${catId}:`, e);
        }

        // Fallback to defaults
        if (fields.length === 0) {
          const def = DEFAULT_SCHEMAS.find((s) => s.categoryId === catId);
          fields = def ? (def.fields as unknown as SchemaField[]) : [];
        }
        return { catId, fields };
      });

      const schemaResults = await Promise.all(schemaPromises);
      const schemaMap: Record<string, SchemaField[]> = {};
      for (const { catId, fields } of schemaResults) {
        schemaMap[catId] = fields;
      }
      setSchemas(schemaMap);

      // 2. Fetch policies (single call — API already expands sub-categories)
      try {
        // Same migration, and this one was already broken: `/integrations/policies`
        // has always required auth, so sending the anon key returned 401, `res.ok`
        // was false, and this dashboard rendered an empty policy list with the
        // failure swallowed into a console.error nobody reads.
        const data = await api.get<{ policies?: unknown[] }>(
          `/integrations/policies?clientId=${user?.id}&categoryId=${categoryId}`,
        );
        setPolicies((data?.policies || []) as typeof policies);
      } catch (e) {
        console.error('Error fetching policies:', e);
      }
    } catch (err) {
      console.error('Error loading page data:', err);
    } finally {
      setLoading(false);
    }
  }, [allCategoryIds, user?.id, categoryId]);

  useEffect(() => {
    if (user?.id) fetchData();
  }, [user?.id, categoryId, fetchData]);

  // ── Helpers ──────────────────────────────────────────────────────────

  const formatValue = (type: string, value: unknown) => {
    if (value === null || value === undefined || value === '') return '-';
    const listText = structuredFieldText(value);
    if (listText !== null) return listText || '-';
    switch (type) {
      case 'currency':
        return formatCurrency(Number(value));
      case 'percentage':
        return `${value}%`;
      case 'date':
      case 'date_inception':
        try {
          return new Date(String(value)).toLocaleDateString('en-ZA', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          });
        } catch {
          return String(value);
        }
      case 'boolean':
        return value ? 'Yes' : 'No';
      default:
        return String(value);
    }
  };

  const getProviderStyle = (providerName: string) => {
    const n = (providerName || '').toLowerCase();
    if (n.includes('discovery')) return { color: '#EC008C', bg: '#FFF0F8' };
    if (n.includes('liberty')) return { color: '#003DA5', bg: '#E6F0FF' };
    if (n.includes('old mutual')) return { color: '#006C44', bg: '#E6F5EF' };
    if (n.includes('sanlam')) return { color: '#0074C9', bg: '#F0F7FC' };
    if (n.includes('momentum')) return { color: '#C61E4A', bg: '#FDF2F5' };
    if (n.includes('brightrock')) return { color: '#FF6B00', bg: '#FFF3E6' };
    if (n.includes('allan gray')) return { color: '#666666', bg: '#F5F5F5' };
    return { color: '#6d28d9', bg: '#F5F0FF' };
  };

  /** Build columns for a given schema */
  const buildColumns = (schema: SchemaField[]): Column<PolicyRecord>[] => [
    {
      header: 'Provider',
      render: (item) => {
        const style = getProviderStyle(String(item.providerName || ''));
        return (
          <div className="flex items-center gap-2.5">
            <div
              className="h-7 w-7 rounded-md flex items-center justify-center border text-[10px] font-bold"
              style={{
                borderColor: style.color + '30',
                backgroundColor: style.bg,
                color: style.color,
              }}
            >
              {String(item.providerName || '??')
                .substring(0, 2)
                .toUpperCase()}
            </div>
            <span className="font-medium text-gray-900 text-sm">
              {String(item.providerName || 'Unknown Provider')}
            </span>
          </div>
        );
      },
    },
    ...schema.map((field) => ({
      header: field.name,
      render: (item: PolicyRecord) => {
        const val = item.data ? (item.data as Record<string, unknown>)[field.id] : null;
        const isCurrency = field.type === 'currency';
        const isPolicy =
          field.id.endsWith('_1') ||
          field.name.toLowerCase().includes('policy') ||
          field.name.toLowerCase().includes('number');
        return (
          <span
            className={`text-sm ${isCurrency ? 'font-medium text-gray-900 tabular-nums' : 'text-gray-600'} ${
              isPolicy ? 'font-mono text-xs' : ''
            }`}
          >
            {formatValue(field.type, val)}
          </span>
        );
      },
    })),
  ];

  // ── Determine schema for the selected policy in the modal ──

  const getSchemaForPolicy = (policy: PolicyRecord): SchemaField[] => {
    if (policy.categoryId && schemas[policy.categoryId]) {
      return schemas[policy.categoryId];
    }
    // Fallback: use first available schema
    const firstKey = Object.keys(schemas)[0];
    return firstKey ? schemas[firstKey] : [];
  };

  // ── Loading State ──

  if (loading) {
    return (
      <BrandPageLoader
        title={`Loading ${title}`}
        message={`Preparing your ${title.toLowerCase()} overview, policy data, and latest service details.`}
      />
    );
  }

  // ── Build table sections ──

  let tableSections: TableSection<PolicyRecord>[] | undefined;

  if (subCategories && subCategories.length > 0) {
    tableSections = subCategories.map((sc) => {
      const sectionPolicies = policies.filter((p) => p.categoryId === sc.categoryId);
      const sectionSchema = schemas[sc.categoryId] || [];
      return {
        id: sc.categoryId,
        title: sc.title,
        subtitle: sc.subtitle,
        emptyMessage: sc.emptyMessage || `No ${sc.title.toLowerCase()} policies found.`,
        data: sectionPolicies,
        columns: buildColumns(sectionSchema),
      };
    });
  }

  // For single-table products, also check for un-sub-categorised policies
  const singleTableData = subCategories ? undefined : policies;
  const singleTableColumns = subCategories
    ? undefined
    : buildColumns(schemas[categoryId] || schemas[Object.keys(schemas)[0]] || []);

  return (
    <div className="contents">
      <ServicePageLayout
        title={title}
        description={description}
        icon={icon}
        themeColor={themeColor}
        data={singleTableData}
        columns={singleTableColumns}
        tableSections={tableSections}
        quickActions={quickActions}
        insights={insights}
        backPath={backPath}
        topContent={topContent}
        onRowClick={(policy) => {
          setSelectedPolicy(policy);
          setShowPolicyModal(true);
        }}
      />

      {/* Policy Detail Modal */}
      {showPolicyModal && selectedPolicy && (
        <PolicyDetailModal
          isOpen={showPolicyModal}
          onClose={() => {
            setShowPolicyModal(false);
            setSelectedPolicy(null);
          }}
          providerName={String(selectedPolicy.providerName || 'Unknown Provider')}
          categoryName={title}
          fields={getSchemaForPolicy(selectedPolicy).map((field) => ({
            id: field.id,
            name: field.name,
            type: field.type,
            value: selectedPolicy.data
              ? (selectedPolicy.data as Record<string, unknown>)[field.id]
              : null,
          }))}
          themeColor={themeColor}
          policyRecord={selectedPolicy}
        />
      )}
    </div>
  );
}
