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
import type { AppUser } from '@/utils/auth/types';
import {
  ServicePageLayout,
  type ServicePageAction,
  type ServicePageInsight,
} from './ServicePageLayout';
import type { AreaSection, PolicyRecord, SchemaField } from './servicePageView';
import type { QuoteServiceId } from '../pages/quote/types';
import { PolicyDetailModal } from '../modals/PolicyDetailModal';
import { api } from '../../utils/api';
import { BrandPageLoader } from '../ui/brand-loader';
import { DEFAULT_SCHEMAS } from '../admin/modules/product-management';
import { planRowsFor, type ClientOverviewData } from '../admin/modules/client-management';
import { clientFromUser, useClientPlanAndOverview } from '../portal/home/useClientPlan';
import {
  PLAN_AREA_FOR_SERVICE,
  PLAN_NEEDS_FOR_SERVICE,
} from '../pages/productsServices/policiesView';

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
  /** The area's id in the portal's services (`risk-management`, ...): finds its rows of the plan. */
  serviceId: QuoteServiceId;
  title: string;
  description: string;
  themeColor: 'purple' | 'blue' | 'green' | 'red' | 'orange' | 'indigo';
  quickActions: ServicePageAction[];
  /** What to say about the client's own figures, or how to read it off their overview. */
  insights:
    ServicePageInsight[] | null | ((overview: ClientOverviewData) => ServicePageInsight[] | null);
  backPath?: string;
  topContent?: React.ReactNode;
  /**
   * Optional sub-category configuration for multi-table layout.
   * When provided, policies are split into separate tables by sub-categoryId,
   * each with its own schema.
   */
  subCategories?: SubCategoryConfig[];
}

const NO_USER = { id: '' } as AppUser;

/**
 * The area in the client's plan: its rows a published analysis has measured,
 * and the area itself, which says whether it is reviewed (an area such as
 * investments is reviewed without a measured row).
 */
function useAreaPlan(user: AppUser | null, serviceId: QuoteServiceId) {
  const client = useMemo(() => clientFromUser(user ?? NO_USER), [user]);
  const { plan, overview } = useClientPlanAndOverview(client);
  const measured = useMemo(() => {
    const needs = PLAN_NEEDS_FOR_SERVICE[serviceId];
    if (!overview || !needs) return [];
    return planRowsFor(overview, 'client').filter(
      (row) => needs.includes(row.need) && row.status !== 'unmeasured',
    );
  }, [overview, serviceId]);
  const areaId = PLAN_AREA_FOR_SERVICE[serviceId];
  const planArea = areaId ? plan?.areas.find((a) => a.id === areaId) : undefined;
  return { measured, planArea, overview };
}

export function DynamicServicePageWrapper({
  categoryId,
  serviceId,
  title,
  description,
  themeColor,
  quickActions,
  insights,
  backPath,
  subCategories,
  topContent,
}: DynamicServicePageWrapperProps) {
  const { user } = useAuth();
  const { measured, planArea, overview } = useAreaPlan(user, serviceId);
  // Map of categoryId → schema fields
  const [schemas, setSchemas] = useState<Record<string, SchemaField[]>>({});
  const [policies, setPolicies] = useState<PolicyRecord[]>([]);
  const [policiesFailed, setPoliciesFailed] = useState(false);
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
        setPoliciesFailed(false);
      } catch (e) {
        console.error('Error fetching policies:', e);
        setPolicies([]);
        setPoliciesFailed(true);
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
    return <BrandPageLoader title={`Loading ${title}`} />;
  }

  // ── The groups of policies, each with its own schema ──

  const sections: AreaSection[] =
    subCategories && subCategories.length > 0
      ? subCategories.map((sc) => ({
          id: sc.categoryId,
          title: sc.title,
          subtitle: sc.subtitle,
          emptyMessage: sc.emptyMessage,
          policies: policies.filter((p) => p.categoryId === sc.categoryId),
          schema: schemas[sc.categoryId] || [],
        }))
      : [
          {
            id: categoryId,
            title: 'Your policies',
            emptyMessage: `You hold nothing in ${title.toLowerCase()} through us yet.`,
            policies,
            schema: schemas[categoryId] || schemas[Object.keys(schemas)[0]] || [],
          },
        ];

  return (
    <div className="contents">
      <ServicePageLayout
        title={title}
        description={description}
        sections={sections}
        quickActions={quickActions}
        insights={typeof insights === 'function' ? overview && insights(overview) : insights}
        backPath={backPath}
        topContent={topContent}
        measured={measured}
        planArea={planArea}
        onRetryPolicies={policiesFailed ? () => void fetchData() : undefined}
        onOpenPolicy={(policy) => {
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
